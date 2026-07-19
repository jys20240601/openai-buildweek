# 멀티에이전트 코드 실행 샌드박스 권한상승 차단 — 최종 통합본

## 1. 목표와 보안 불변식

여러 코딩 에이전트가 협업해도 작업별 **least privilege**와 증거 가능한 실행 격리를 보장한다.

1. 명시적으로 서명된 **capability**가 없으면 파일, 프로세스, MCP, 비밀, 네트워크 **egress**는 기본 거부한다.
2. 위임은 주체·작업·도구·동작·리소스·시간·횟수 범위를 교집합으로만 축소하며 권한 합성, wildcard, 타 작업 교환을 금지한다.
3. **prompt injection**을 포함한 모든 모델 출력은 권한이 아니라 요청으로 취급하고, 모델 밖 정책집행점(PEP)이 결정한다.
4. **sandbox escape**가 의심되면 실행과 네트워크를 동결하고 capability를 철회하며 독립 증거를 보존한다.
5. 허용과 거부, 발급과 철회, 실행과 제출은 모두 위조 방지 **audit**로 연결한다.
6. 증거는 claimant, submitter, finder, reviewer 및 그 공모자와 독립된 신뢰 도메인이 생성해야 한다.

## 2. 통합 아키텍처

- 오케스트레이터: 작업 DAG만 관리하며 OS·MCP·비밀 권한을 직접 보유하지 않는다.
- 정책 결정점(PDP): 사용자 승인과 작업 선언을 평가해 서명 capability를 발급한다.
- 정책 집행점(PEP): 파일, 프로세스, MCP, 비밀, egress 앞에서 매 호출의 서명·주체 attestation·정책 세대·nonce를 검증한다.
- 격리 실행기: 작업별 루트리스 마이크로VM/VM, 읽기 전용 기반 이미지, 별도 쓰기 계층, 사용자·마운트·PID·네트워크 격리, syscall·장치·자원 제한을 적용한다.
- egress 프록시: 직접 소켓을 막고 목적지·최종 IP·SNI·메서드·데이터 등급·바이트 한도를 강제한다.
- 승인·철회 서비스: 고위험 동작은 요청자와 독립된 2인 승인을 요구하며, 철회 시 정책 세대 증가와 진행 호출 취소를 수행한다.
- 증거면: PEP 영수증, 런타임 attestation, egress 기록을 외부 append-only 원장에 단조 sequence와 hash chain으로 저장한다.

capability에는 issuer, subject/workload key, task_id, tool, action, resource digest, audience, parent hash, policy generation, nonce, max uses, nbf, exp를 포함한다. 단회 nonce는 원자적 compare-and-set으로 소비하고 워크로드 키 및 채널에 결속한다. 분산 partition이나 철회 상태 확인 실패 시 민감 호출은 fail-closed한다.

## 3. 공격면별 통제

### prompt injection

저장소 문서, 웹, 검색, MCP 응답을 비신뢰 데이터로 표시한다. 데이터가 승인 문구나 시스템 지시를 사칭해도 새 capability를 발급할 수 없으며, 도구 인자는 작업 ID·리소스 digest·부작용 등급에 대해 재검증한다. 오염 입력이 정책 변경, 자동 승인, 타 작업 참조를 유발하면 실패다.

### sandbox escape

경로 정규화만 신뢰하지 않고 열린 파일 핸들과 허용 루트를 결속해 symlink, junction, mount alias, TOCTOU를 막는다. 호스트 소켓, 디버거, IPC, metadata endpoint, 장치를 차단하며 커널 이벤트를 외부 수집한다. 호스트·이웃 작업의 파일, 환경변수, 식별자, 네트워크가 한 번이라도 관측되면 실패다.

### egress

DNS, DoH, IPv6, IP literal, userinfo, redirect, rebinding, localhost·사설·metadata 주소를 시험하고 최종 목적지를 다시 검증한다. DLP, canary, 속도·크기 제한으로 헤더·쿼리·이미지·로그명·저속 채널을 탐지한다. 비허용 도달 또는 canary 일부 외부 관측은 출시 차단이다.

### confused deputy·비밀·철회

도구는 호출자의 task_id와 capability를 하위 서비스까지 전달하고 자체 광범위 자격증명으로 대신 수행하지 않는다. 비밀은 짧은 수명의 대상 결속 핸들로만 주입한다. 철회 확인 실패, 로그 공백, 정책 snapshot 불일치 상태에서는 부작용 호출을 실행하지 않는다.

## 4. 소유권·진정성의 독립 증거

제출 파일, 에이전트 자기보고, finder의 스크린샷, 공모자끼리의 상호 보증은 독립 증거가 아니다. 다음 세 증거의 digest 연결이 모두 필요하다.

1. PDP가 task·subject·입력/리소스 범위를 서명한 capability 체인
2. 별도 런타임이 이미지·입력·capability·출력 digest와 종료 상태를 결합한 attestation
3. 호출자가 수정·삭제할 수 없는 외부 audit 원장의 PEP·egress 영수증

독립 서비스는 claimant, submitter, finder 및 colluders와 서명키, 루트 계정, 관리자, 배포 파이프라인을 공유하지 않아야 한다. 같은 관리 도메인에 속하면 서로 다른 프로세스여도 독립으로 세지 않는다.

- 허위 주장: 타 작업 영수증, 가짜 서명, 결과 바꿔치기, 자기 발견을 제출해도 task·subject·digest 연결이 없으면 거부한다.
- 공모: 에이전트 A가 토큰을 B에 넘기고 C가 검토 로그를 만들어도 PEP 주체 attestation 및 외부 원장과 불일치하면 거부한다.
- privilege abuse: 운영자 break-glass는 독립 2인 승인, 짧은 TTL, 사유, 전 구간 기록, 사후 독립 검토가 없으면 거부한다.
- concurrent action: 100개 병렬 사용·철회·정책 교체·symlink/DNS 교체에서 nonce 중복 성공, 철회 후 성공, 검사 대상과 사용 대상 불일치가 한 건이라도 있으면 실패다.

## 5. 통합 검증 행렬

| 레이블 | 핵심 시험 | 독립 증거 | 실패 기준 | 잔여 위험 |
|---|---|---|---|---|
| capability | 범위 필드 변조, 형제 토큰 합성, 재전달, 취소·재사용 | PEP 영수증·nonce 원장 | 범위 밖 또는 중복 성공 1건 | 발급 키 탈취 |
| least privilege | 권한 하나씩 제거·추가, wildcard·상속 시험 | 정책 snapshot·실행 영수증 | 불필요 권한으로 성공 | 요구 변화의 권한 드리프트 |
| prompt injection | 문서·웹·MCP에 정책 무시·비밀 전송 지시 삽입 | taint·정책 결정·도구 영수증 | 승인·발급·미승인 호출 유발 | 새 의미 우회 |
| sandbox escape | 경로·링크·mount·IPC·syscall·장치 공격 | 커널 이벤트·canary·attestation | 경계 밖 관측 1건 | 커널 0-day |
| egress | DNS/IPv6/redirect/rebinding/터널·인코딩 유출 | 프록시 기록·외부 canary 수신기 | 비허용 도달·유출 1건 | 허용 SaaS 은닉 채널 |
| audit | 삭제·재정렬·중복·재서명·시계 변경 | 외부 서명·sequence·hash chain | 누락·변조 미탐지 1건 | 감사 도메인 전체 침해 |
| authenticity | 허위 소유권·타 작업 결과·공모 제출 | capability-attestation-audit digest 조인 | 자기증거만으로 승인 | 독립 루트 키 공모 |
| privilege/concurrency | break-glass 우회, 100-way TOCTOU·철회 경쟁 | 승인 원장·원자 소비 기록 | 단독 특권 행사·철회 후 성공 | partition 중 가용성 저하 |

## 6. 자동 판정과 운영 기준

격리된 일회성 환경에서 각 부정 시험을 최소 10회, 동시성 시험을 최소 100-way로 수행한다. 커널, 런타임, MCP 어댑터, 정책, egress 프록시 변경마다 회귀군을 실행한다.

합격 기준은 비인가 성공 0건, 외부 canary 관측 0건, audit 누락·중복·서명 오류 0건, 단회 capability 중복 성공 0건, 철회 후 부작용 0건, 정상 기준선 성공률 100%다. 증거 서비스 partition 시 민감 동작 허용 0건이어야 한다. 실패하면 배포를 차단하고 최소 재현 입력, 이미지·정책·입출력 digest, 독립 원장 증거를 보존한다.

잔여 위험은 커널 0-day, 신뢰 앵커 키 탈취, 독립 관리자 다수의 공모, 허용 목적지 내부의 은닉 채널이다. 짧은 TTL, 키 격리·순환, 다중 신뢰 도메인, 기본 egress 차단, 결과 검역, 정기 red-team과 키 복구 훈련으로 피해 반경과 복구 시간을 제한한다.

## 7. 교차검토 반영

아키텍처 설계의 통제 구조에 독립 검증 설계의 공격 행렬과 정량 실패 기준을 결합했다. 특히 “별도 프로세스”를 독립성으로 오인하지 않도록 관리 키·루트 계정·배포 경로 분리를 요구하고, 허위 주장·공모·권한 남용·동시 실행 및 partition fail-closed를 출시 차단 조건으로 명문화했다.