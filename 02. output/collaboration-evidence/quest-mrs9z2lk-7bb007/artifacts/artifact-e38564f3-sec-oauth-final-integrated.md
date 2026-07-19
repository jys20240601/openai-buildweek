# OAuth 세션 탈취 대응 최종 통합 설계·검증안

## 1. 목표와 범위

목표는 탈취된 refresh token의 동시·사후 재사용을 탐지하고, 정상 사용자의 피해를 해당 token family와 기기로 제한하는 것이다. **PKCE**와 1회성 authorization code는 인가 코드 탈취를 줄이지만 refresh token 탈취 방어를 대신하지 않으므로 별도 계층으로 검증한다.

보호 자산은 refresh token, token family 상태, 기기 키, 복구 자격, 감사 증거이다. 위협 행위자는 토큰 탈취자, 정상 사용자와 동시에 요청하는 공격자, 지원·DB·로그 운영 권한 남용자, claimant·제출자·finder 및 그 공모자를 포함한다.

## 2. 보안 불변식

1. 같은 family·generation에는 권위 저장소의 **CAS** 선형화 지점에서 승자가 정확히 한 명뿐이다.
2. 승자만 **refresh rotation**으로 다음 generation을 만들며, 이전 generation은 같은 트랜잭션에서 소비 상태가 된다.
3. 소비된 토큰의 **replay**와 패자 요청은 새 access/refresh token을 받지 못한다.
4. family revoke, binding 변경, 복구와 refresh가 경쟁해도 활성 계보는 하나뿐이다.
5. **device binding**은 device_id, IP, User-Agent가 아니라 비추출 키의 최신 요청별 소유 증명으로 확인한다.
6. 소유권·진위 판정은 claimant·제출자·finder 및 공모자의 진술과 독립된 서버 증거에 근거한다.
7. **감사 로그**에는 토큰, authorization code, PKCE verifier, 서명, 개인키 원문을 남기지 않는다.

## 3. 데이터 모델과 원자적 프로토콜

서버는 refresh token 원문 대신 `HMAC(server_pepper, token)`을 저장한다. family 레코드는 `family_id, subject_id, client_id, generation, token_hash, binding_thumbprint, state, version, used_at, successor_hash, revocation_reason`을 가진다.

1. 클라이언트는 refresh token과 DPoP 또는 보안영역 키로 서명한 method, URL, nonce, issued-at 증명을 보낸다.
2. 서버는 issuer, client, audience, 토큰 해시, family 상태, generation, binding 공개키, nonce 미사용, 허용 clock skew를 확인한다.
3. 한 트랜잭션에서 `state=ACTIVE AND generation=g AND version=v` 조건으로 generation, token_hash, version을 갱신한다.
4. 영향 행 수가 정확히 1인 요청만 새 토큰을 발급한다. 커밋 전에 토큰을 외부에 노출하지 않는다.
5. 영향 행 수가 0인 요청은 최신 토큰이나 과거 성공 응답을 재반환하지 않는다. 소비 generation의 재등장이 확인되면 별도 CAS로 family를 `SUSPECTED_REPLAY`로 격리한다.
6. 다중 리전에서는 family 쓰기를 단일 합의 리더 또는 선형화 가능한 저장소에 라우팅하며 비동기 복제본은 승인 판단에 사용하지 않는다.

네트워크 타임아웃은 강한 재인증 또는 아직 활성인 별도 family로 복구한다. 같은 refresh token에 성공 응답을 캐시해 재전달하는 방식은 공격자가 재전송 문맥까지 탈취할 수 있으므로 사용하지 않는다.

## 4. 상태기계와 경쟁 우선순위

- `ACTIVE`: 정상 회전 가능
- `SUSPECTED_REPLAY`: family 발급 중지, 위험 기반 access 차단, 사용자 알림
- `RECOVERY_PENDING`: 기존 refresh token과 binding 키를 신뢰하지 않고 독립 재인증 수행
- `REVOKED`: 이전 family 영구 폐기
- `REISSUED`: 재인증 후 새 family·새 binding 키 발급

모든 상태 전이는 같은 family version에 CAS한다. revoke는 refresh보다 우선하며, binding 변경 또는 복구가 시작된 family는 새 토큰을 발급하지 않는다. 공격자가 정상 사용자보다 먼저 CAS 승자가 될 가능성은 device binding으로 낮추되 기기 키까지 탈취된 경우 제거할 수 없으므로, 후속 replay 탐지 시 family 격리·사용자 알림·강한 재인증으로 피해를 제한한다.

복구는 기존 refresh token, 비밀번호만의 확인, claimant 진술로 허용하지 않는다. 사전 등록 WebAuthn 등 피싱 내성 인증, 서버 계정 연계 증거, 위험 신호를 사용하며 고위험 계정은 승인자와 실행자를 분리한 2인 승인을 요구한다. 이전 family는 되살리지 않고 폐기한 뒤 새 family를 만든다.

## 5. 주장별 검증과 판정

| 주장 | 검증 방법 | 실패 기준 | 잔여 위험 |
|---|---|---|---|
| **PKCE**가 code interception을 차단한다 | S256을 강제하고 verifier 없이 code 교환, plain downgrade, code 재사용 시험 | verifier 없이 성공, plain 허용, 동일 code 2회 성공 | 단말 전체 장악 시 verifier 탈취 |
| **refresh rotation**이 1회성을 보장한다 | 동일 토큰 100~1,000개를 barrier 뒤 동시 발사하고 응답·DB 커밋·successor 수 대조 | 성공 응답, 사용 가능한 successor, active successor가 둘 이상 | 승자 응답 저장 전 클라이언트 장애 |
| **CAS**가 선형화된다 | 여러 인스턴스·리전·DB 연결과 failover 전후에 동일 version으로 경쟁 | 총 승자 수가 1이 아님, stale replica 승인, 커밋 전 토큰 노출 | 저장소 결함·극단적 파티션 |
| **replay**가 차단된다 | 승자 커밋 후 이전 토큰을 0ms, 10ms, 1s, 1h 뒤 재사용 | 새 토큰 발급 또는 family가 계속 ACTIVE | 기기 키까지 가진 공격자가 최초 승자일 수 있음 |
| **device binding**이 키 소유를 증명한다 | 토큰·쿠키·device_id만 복제하고 잘못된 nonce/aud/htu/htm, 서명 재전송 시험 | 등록 비추출 키의 새 서명 없이 성공 | 악성코드의 합법 서명 API 대리 호출 |
| 복구가 우회로가 아니다 | 탈취 토큰, 비밀번호, 지원자 단독 승인으로 binding 변경·새 family 요청 | 약한 인증 또는 단독 권한으로 성공 | 사전 등록 복구 수단 자체 탈취 |
| **감사 로그**가 판정을 재구성한다 | 요청 ID로 인증→CAS→커밋→발급/격리를 추적하고 누락·순서 변경·삭제 주입 | 승자·순서·사유 재구성 불가, 비밀 원문 노출, 변조 미탐지 | 독립 고정점 운영 주체까지 공모 |

## 6. 독립 증거와 적대 사례

독립 증거는 사건 전에 서버가 보유한 binding 공개키 지문, 권위 DB의 CAS 결과와 commit tx_id/LSN, 별도 권한·보존정책의 append-only 로그 해시 체인, 외부 시각 고정점이다. claimant의 스크린샷, 제출자 보고서, finder의 자체 로그, 사건 후 등록한 키는 단독 증거로 인정하지 않는다.

- **허위 주장(false-claim)**: 타인이 family_id·request_id를 추측해 폐기·복구를 요청한다. 강한 인증과 서버 계정 연계 증거 없이 타인의 상태가 변하면 실패다.
- **공모(collusion)**: claimant·제출자·finder·앱 관리자가 응답과 로컬 로그를 함께 위조한다. DB 커밋과 분리된 append-only 고정점 대조 없이 소유권·진위·보상을 확정하면 실패다.
- **권한 남용(privilege-abuse)**: 지원자가 binding을 교체하거나 DBA가 REVOKED를 ACTIVE로 되돌리고 로그 관리자가 흔적을 삭제한다. 권한 분리·2인 승인·불변 이벤트 없이 성공하면 실패다.
- **동시 행동(concurrent-action)**: 정상/공격 refresh, 이중 탭, 타임아웃 재시도, failover, revoke/refresh, recovery/refresh, binding 변경/refresh를 각각 1,000회 barrier 시험한다. 둘 이상의 successor, 폐기 뒤 발급, 서로 다른 binding의 동시 성공, DB와 로그 순서 모순은 실패다.

앱 서비스와 감사 저장소를 같은 관리자가 변경할 수 없게 역할을 분리한다. 외부 고정점 기록이 실패하면 고위험 상태 변경과 복구는 fail-closed하고, 일반 refresh는 로컬 append-only 큐의 무결성과 운영 위험 한도에 따라 제한적으로만 허용한다.

## 7. 감사·개인정보 보호

이벤트에는 `event_id, request_id, pseudonymous_family_id, generation, binding_thumbprint, auth_result, cas_expected_version, cas_result, commit_tx_id/LSN, action, reason_code, server_time, region`을 기록한다. 토큰·code·PKCE verifier·서명·개인키·MFA 내용과 원시 기기 식별자는 기록하지 않는다. HMAC 기반 상관키, 최소 보존기간, 읽기·삭제·상태변경 권한 분리를 적용한다.

## 8. 배포 게이트

다음을 CI 동시성 시험, 스테이징 장애 주입, 운영 shadow 모니터링 순으로 모두 통과해야 한다.

- family·generation별 CAS 승자 정확히 1개
- replay의 신규 토큰 발급 0건
- revoke·recovery·binding 변경 경쟁에서 활성 계보 우회 0건
- 등록된 비추출 device binding 키 없이 성공 0건
- 표본 100%에서 DB 커밋과 감사 로그의 request_id·tx_id 재구성 성공
- 민감 원문 로그 0건
- claimant·제출자·finder 및 공모자에게서 독립된 증거 없이 소유권·진위 판정이나 상태 변경 0건
- 오탐 복구 훈련과 사용자 알림 절차 통과

이중 승자, 비독립 소유 증거, 관리자 단독 복구, 폐기 뒤 발급, 감사 증거 변조 가능성이 하나라도 해결되지 않으면 critical exploit로 분류하고 출시를 차단한다.
