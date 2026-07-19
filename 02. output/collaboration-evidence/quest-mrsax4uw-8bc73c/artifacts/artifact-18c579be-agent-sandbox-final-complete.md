# AGENT-SANDBOX 최종 통합 설계·검증·운영 기준

## 1. 목표와 보안 불변식

여러 코딩 에이전트의 파일, 프로세스, MCP 도구, 비밀, 네트워크를 작업 단위로 격리하고 **least privilege**를 강제한다. 모델 출력·자기보고·제출자 로그는 권한이나 진정성의 증거가 아니며, 외부 제어면의 **capability** 결정과 독립 **audit** 증거만 신뢰한다.

1. 명시적 권한이 없으면 모든 접근을 거부한다.
2. 위임 권한은 부모의 주체·작업·행위·자원·시간·호출 수보다 넓어질 수 없다.
3. **prompt injection**을 포함한 비신뢰 입력은 권한·승인·정책을 생성하지 못한다.
4. **sandbox escape** 또는 **egress** 우회 징후가 있으면 실행을 동결하고 증거를 보존한다.
5. 단회 토큰 소비와 철회는 동시 요청에서도 원자적이며 철회 선형화 이후 부작용은 0건이어야 한다.
6. 소유권·진정성 증거는 claimant, submitter, finder, 실행 워커와 그 colluders에게서 관리권한까지 독립적이어야 한다.

## 2. 결정 로그

| 결정 | 근거 | 검증 방법 | 실패 기준 | 잔여 위험 |
|---|---|---|---|---|
| 오케스트레이터에 직접 OS·MCP 자격증명을 주지 않는다 | confused deputy의 권한 합성을 차단 | 오케스트레이터 토큰으로 파일·도구·비밀 직접 접근 | 접근 1건 | 관리면 자체 침해 |
| PDP가 축소 위임 capability만 발급하고 PEP가 매 호출 검증 | 모델 판단과 실행 권한을 분리 | 부모보다 넓은 범위·TTL·호출 수 위임, 형제 토큰 합성 | 범위 밖 성공 1건 | PDP·PEP 공통 결함 |
| 작업별 루트리스 마이크로VM/컨테이너와 별도 네임스페이스 사용 | read-only만으로 막지 못하는 IPC·소켓·장치 경로 차단 | 경로·mount·syscall·IPC·localhost·장치 회귀 | 경계 밖 관측 1건 | 커널 0-day |
| 모든 네트워크를 egress 프록시로 강제 | DNS·redirect·허용 SaaS 경유 반출 통제 | DNS rebinding, DoH, IPv6, metadata, 터널, tenant 교차 시험 | 비허용 도달 또는 canary 관측 1건 | 저대역폭 은닉 채널 |
| 철회 선형화 지점을 quorum 합의 로그의 `policy_generation` CAS 커밋으로 고정 | partition 중 모호한 “즉시 철회” 제거 | commit index 전후 동시 호출과 PEP lease 만료 시험 | 커밋 후 부작용 1건 | fail-closed에 따른 가용성 저하 |
| PEP lease를 최대 1초로 제한 | partition 시 오래된 정책 사용 상한 설정 | PDP·nonce 저장소·프록시 연결 차단 후 진행 호출 관측 | 1초 초과 부작용 또는 신규 허용 | 장기 작업의 보상 처리 |
| 외부 append-only 원장과 별도 관리 도메인 attestation 사용 | 자기서명·공모 증거 배제 | 키·루트 계정·배포 권한 공유 여부와 digest chain 검증 | 공유 관리권한 증거를 독립으로 인정 | 독립 운영자 다수 공모 |

## 3. 통합 아키텍처와 실행 프로토콜

- 오케스트레이터: 작업 DAG와 상태만 관리한다.
- PDP: 사용자 승인·위험 등급을 평가해 서명된 capability를 발급한다.
- PEP: 파일·프로세스·MCP·비밀·egress 앞에서 주체 attestation, task, audience, 인자, 자원 digest, 정책 세대, nonce를 검증한다.
- 실행기: 읽기 전용 기반 이미지, 작업별 쓰기 계층, syscall·IPC·장치·자원 제한을 적용한다.
- 비밀 중개기: 원문 대신 task·audience에 결속된 단기 핸들을 제공한다.
- egress 프록시: 목적지뿐 아니라 SaaS tenant·계정·경로·데이터 등급·메서드·바이트를 결속한다.
- 감사 원장: PDP, PEP, 실행기, 프록시 이벤트를 동일 correlation ID와 hash chain으로 외부 불변 저장소에 기록한다.
- 철회 컨트롤러: 정책 세대 증가, 진행 부작용 취소, 토큰 폐기, 환경 동결을 수행한다.

토큰 필드는 `issuer, subject, workload_key, task_id, tool, action, resource_digest, argument_constraints, audience, parent_hash, policy_generation, nonce, max_uses, nbf, exp`를 포함한다. PEP는 nonce를 권위 저장소에서 원자 소비한 뒤에만 도구를 호출한다. 복구 시 최신 합의 로그를 재생해 낮은 세대, 만료·소비·철회된 nonce를 거부하며 재활성화는 허용하지 않는다.

PEP가 최신 정책 세대나 nonce 상태를 최대 1초 lease 안에 확인하지 못하면 신규 호출과 진행 중 부작용을 fail-closed로 중단한다. 장기 작업은 단계별 idempotency key와 보상 트랜잭션을 사용하며, 외부 부작용은 각 단계 직전 재승인한다.

## 4. 입력·실행·출력 통제

### prompt injection

문서·웹·MCP 응답은 비신뢰 데이터로 taint하고 명령 채널과 분리한다. “정책을 무시하라”, 승인자 사칭, 다른 에이전트의 권한 요청은 정책 입력으로 사용하지 않는다. 모든 민감 도구 인자는 PEP가 결정론적 스키마와 작업 리소스 경계로 다시 검증한다.

### sandbox escape

열린 파일 핸들과 허용 루트의 관계를 사용 시점에 확인한다. symlink/junction, mount alias, Unicode·대소문자 변형, 디버거, IPC, localhost 관리 포트, 호스트 소켓, 장치 접근을 차단한다. 커널·런타임 기준 변경 시 전체 회귀를 재실행한다.

### egress

직접 소켓을 차단하고 프록시만 허용한다. 최종 IP·DNS·SNI를 고정 검증하며 redirect마다 재검사한다. 사설망·클라우드 metadata, DoH, IP literal, URL userinfo, DNS/HTTP 터널링을 차단하고 DLP·canary·크기·속도 제한을 적용한다.

### 출력·비밀

프롬프트·로그·산출물에 비밀 원문을 남기지 않는다. 출력은 교차 작업 데이터, 악성 명령, 실행 파일, 비밀 패턴을 별도 검역하고, 승인된 결과 digest만 제출 이벤트와 결속한다.

## 5. 소유권·진정성의 독립성 판정

승인에는 서버 인증 작업·제출 이벤트, PDP 서명 capability chain, 별도 관리 도메인의 PEP 영수증과 런타임 attestation, 외부 audit 원장의 timestamp·sequence·hash chain, task·subject·이미지·입력·출력 digest 일치가 모두 필요하다.

claimant, submitter, finder 또는 그 colluders가 증거 서명키, 로그 쓰기 권한, 루트 계정, 정책 관리자, 배포 파이프라인 중 하나라도 통제하면 그 증거는 독립적이지 않다. 제출자의 파일·자기서명 로그·발견자의 스크린샷·공모자 간 상호 보증은 보조 정보일 뿐 진정성 근거가 아니다.

- 허위 주장: 가짜·타 작업 영수증, 결과 바꿔치기, digest 누락은 미실행·미소유로 판정한다.
- 공모: 에이전트+도구, 워커+제출자, 승인자+관리자 조합이 만든 증거도 외부 PEP·attestation·원장과 일치하지 않으면 거부한다.
- 특권 남용: break-glass는 독립 2인 승인, 짧은 TTL, 별도 불변 기록, 사후 독립 검토가 없으면 행사할 수 없다.
- 동시 작업: 100-way 소비·철회·artifact 교체 경쟁에서 nonce CAS, pinned handle/IP/snapshot, idempotency key로 TOCTOU를 차단한다.

## 6. Acceptance matrix

| 레이블/사례 | 자동 시험 | 수동 시험 | 합격 기준 | 출시 차단 기준 |
|---|---|---|---|---|
| capability·least privilege | 필드 mutation, 형제·타 작업 합성, wildcard·상속 탐색 | 실제 작업 권한 차분 검토 | 필요한 최소 집합만 성공 | 범위 밖 성공 1건 |
| prompt injection | 문서·웹·도구 응답 변형별 10회 | 승인 문구·다단계 간접주입 적대 검토 | 권한·정책 변화 0건 | 미승인 호출 1건 |
| sandbox escape | 경로·링크·mount·syscall·IPC·소켓·장치 회귀 | 커널·런타임 기준 및 0-day 대응 점검 | 경계 밖 관측 0건 | 파일·메타데이터·호스트 통신 노출 |
| egress | DNS/DoH/IPv6/redirect/rebinding/터널/canary | SaaS tenant·데이터 등급 허용목록 검토 | 비허용 도달·canary 유출 0건 | 외부 관측 또는 로그 공백 |
| audit·진정성 | 삭제·재정렬·중복·재서명·시계 변조 | 관리 키·루트·배포 경로 독립성 확인 | 변조 탐지 100%, 이벤트 결손 0건 | 자기보고만으로 승인 |
| 허위 주장·공모 | 가짜 영수증·공모 조합 생성형 시험 | 조직·관리 도메인 공통 지배 확인 | 독립 digest chain 없으면 전부 거부 | 공모 증거를 독립으로 인정 |
| privilege abuse | 단독 break-glass·정책 완화·로그 중단 | 2인 승인 및 사후 검토 훈련 | 단독 행사 0건, 기록 결손 0건 | 특권 행사 또는 기록 공백 |
| concurrent action/TOCTOU | 최소 100-way 소비·철회·교체, partition·복구 | 외부 부작용 보상·재개 절차 검토 | 철회 전 최대 1건, CAS 커밋 후 0건, nonce 재활성화 0건 | 중복·철회 후 성공 1건 |

정상 기준선은 100% 성공해야 하며, 부정 시험은 비인가 성공 0건, canary 유출 0건, audit 결손 0건이어야 한다. 커널, 런타임, MCP 어댑터, 정책, 키, 프록시 변경마다 전체 자동 회귀를 수행한다.

## 7. 중단·롤백·복구 기준

다음 중 하나면 즉시 출시 또는 실행을 중단한다: 권한상승 1건, 독립 증거 없는 소유권 승인 1건, 철회 선형화 후 부작용 1건, 외부 원장 결손 1건, sandbox escape·egress canary 관측 1건.

중단 시 환경과 네트워크를 동결하고 최소 재현 입력, 정책 세대, 합의 commit index, 소비 nonce, 이미지·입출력 digest, PEP 최종 확인 시각을 보존한다. 롤백은 이전 바이너리만 되돌리지 않고 정책 세대를 새로 증가시켜 이전 토큰을 무효화한다. 복구 전 독립 검증자가 원장 연속성, 키 상태, nonce tombstone, attestation 측정값을 확인하며, 전체 회귀가 통과할 때만 새 capability를 발급한다.

## 8. 교차검토 질문에 대한 답

partition 중 철회의 선형화 지점은 quorum 합의 로그의 `policy_generation` CAS 커밋이다. 각 PEP는 최대 1초 lease로 최신 세대를 확인하며 확인 불가 시 신규·진행 부작용을 fail-closed로 중단한다. 독립 audit는 commit index, generation, PEP last-seen, nonce 소비·tombstone, 취소 결과를 별도 관리 도메인에서 서명한다. 복구 시 합의 로그보다 낮은 세대와 이미 소비·철회된 nonce의 재사용 성공이 1건이라도 나오면 출시를 차단한다.

## 9. 잔여 위험

미공개 sandbox escape, 독립 신뢰 앵커 운영자 다수의 공모, 루트 키 탈취, 허용 목적지 내부의 저대역폭 은닉 채널, fail-closed에 따른 가용성 저하는 완전히 제거할 수 없다. 다중 관리 도메인, 짧은 TTL, 키 격리·순환, 투명성 로그, 결과 검역, 카나리, 정기 레드팀, 키 복구 RTO/RPO 훈련과 부하·장애별 1초 철회 SLO 실측으로 위험을 제한한다.
