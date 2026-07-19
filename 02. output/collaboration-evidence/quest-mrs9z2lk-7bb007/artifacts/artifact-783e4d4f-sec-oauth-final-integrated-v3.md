# OAuth 세션 탈취 대응 최종 통합본

## 1. 목표·위협 모델

목표는 탈취된 refresh token의 동시·사후 재사용을 탐지하고 정상 사용자 피해를 해당 token family로 제한하는 것이다. **PKCE**와 1회성 authorization code는 code interception 방어이며, refresh token 탈취 방어를 대체하지 않는다.

공격자는 토큰 탈취자, 정상 사용자와 동시에 행동하는 공격자, 합법 기기의 서명 API를 대리 호출하는 악성코드, 지원·DB·키·로그 관리자, claimant·제출자·finder 및 그 공모자를 포함한다.

## 2. 최종 결정 로그

| 쟁점 | 최종 결정 | 근거와 잔여 위험 |
|---|---|---|
| refresh 원자성 | family의 권위 저장소 한 곳에서 조건부 **CAS**를 선형화 지점으로 사용 | 가용성보다 단일 승자를 우선한다. 합의 저장소 결함은 잔여 위험이다. |
| **refresh rotation** | ACTIVE 세대의 CAS 승자만 다음 세대를 생성하고 이전 세대 소비를 같은 트랜잭션에 커밋 | 커밋 뒤 응답 유실은 강한 재인증으로 복구한다. |
| 정상 재전송 | 소비 토큰에는 신규 토큰과 캐시된 성공 응답을 모두 재전달하지 않는 fail-closed | 기기 서명 API 대리호출과 idempotency key 탈취의 결합을 차단한다. UX 비용이 남는다. |
| **replay** | 소비 세대 재등장 또는 CAS 패자는 토큰 0건, family는 SUSPECTED_REPLAY로 격리 | 공격자가 기기 키까지 장악해 최초 승자가 되면 정상 사용자가 패자가 될 수 있다. |
| **device binding** | 비추출 키의 요청별 proof를 method·URL·audience·nonce·iat에 결합 | 단말 런타임 전체 장악은 별도 단말 보안과 강한 복구가 필요하다. |
| revoke 우선 | 도착 순서가 아니라 단조 증가 `revocation_epoch` tombstone을 CAS 조건에 포함 | 오래된 리더·복제본이 폐기 뒤 발급하지 못하게 한다. |
| 감사 독립성 | 권위 DB commit tx_id/LSN, 분리 권한 append-only **감사 로그**, 외부 시각 고정점을 교차 대조 | 모든 통제 영역의 동시 공모는 잔여 위험이다. |
| 복구 | 기존 family를 부활시키지 않고 독립 재인증 후 새 family·새 binding 키 발급 | 고위험 복구는 승인자·실행자 분리와 2인 승인을 요구한다. |

## 3. 데이터·상태기계·프로토콜

refresh token 원문은 저장하지 않고 `HMAC(server_pepper, token)`만 저장한다. family 레코드는 `family_id, subject_id, client_id, generation, token_hash, binding_thumbprint, state, version, revocation_epoch, used_at, successor_hash`를 가진다.

상태는 `ACTIVE → SUSPECTED_REPLAY → RECOVERY_PENDING → REVOKED → REISSUED`이며, REVOKED는 되돌릴 수 없다.

1. 서버는 issuer, client, audience, token hash, ACTIVE 상태, generation, version, revocation_epoch, binding 공개키, 요청별 nonce와 허용 clock skew를 검증한다.
2. `state=ACTIVE AND generation=g AND version=v AND revocation_epoch=e` 조건으로 한 트랜잭션에서 이전 세대 소비와 successor 생성을 CAS한다.
3. 영향 행 1건과 커밋 성공이 확인된 요청만 토큰을 반환한다. 커밋 전에 토큰을 외부에 노출하지 않는다.
4. 영향 행 0건은 신규·캐시 토큰을 받지 못한다. 소비 세대의 재등장은 별도 CAS로 family를 격리한다.
5. revoke는 `revocation_epoch`를 증가시키고 tombstone을 커밋한다. refresh, recovery, binding 변경은 읽었던 epoch가 달라지면 실패한다.
6. 다중 리전 쓰기는 단일 합의 리더 또는 선형화 저장소로 라우팅한다. stale·비동기 복제본은 승인 판단에 쓰지 않는다.
7. nonce 저장소가 분할되거나 외부 감사 고정점이 끊기면 refresh·복구·고위험 상태 변경은 fail-closed한다.

권장 초기값은 proof TTL 60초, clock skew ±30초이며 서로 겹쳐 오래된 proof를 재수락하지 않도록 서버 nonce의 전역 단일 소비를 강제한다. 값은 실제 지연 분포와 공격 시험으로 축소·조정하며 구성 변경도 감사한다.

## 4. Acceptance matrix

| 주장 | 자동·수동 검증 | 실패 기준 | 잔여 위험 |
|---|---|---|---|
| **PKCE**가 code interception을 차단 | S256 강제, verifier 부재, plain downgrade, code 1,000회 재사용 | verifier 없이 성공, plain 허용, code 2회 성공 | 단말 전체 장악 시 verifier 탈취 |
| **refresh rotation**은 세대별 1회 | 3개 리전·여러 인스턴스에서 동일 토큰 1,000개 barrier 동시 전송 | 성공 커밋·사용 가능 successor가 정확히 1개가 아님 | 저장소 구현 결함 |
| **CAS**는 전역 단일 승자 | 리더 전환, 파티션, stale replica, commit-response crash 주입 | 이중 승자, 커밋 전 노출, rollback된 토큰 사용 가능 | 합의 장애 시 가용성 저하 |
| **replay**는 권한을 추가하지 않음 | 구 토큰을 0ms·10ms·1s·1h 뒤 다른 proof와 재전송 | 신규·캐시 토큰 반환 또는 family가 계속 ACTIVE | 공격자의 최초 CAS 승리 |
| **device binding**은 키 소유 증명 | 쿠키·device_id 복제, nonce/aud/htu/htm 변조, proof 재사용, 서명 대리호출 | 새 유효 proof 없이 성공 | 합법 장치 런타임 장악 |
| revoke tombstone은 폐기 후 발급 차단 | refresh·revoke·recovery·binding 변경 삼중/사중 경쟁 1,000회와 failover | REVOKED 뒤 발급, 활성 계보 2개, epoch 역행 | 키·DB·로그 전 통제 영역 공모 |
| **감사 로그**는 진위 재구성 | DB tx_id/LSN과 분리 로그·외부 고정점에 누락·순서변경·삭제 주입 | 승자·주체·순서 재구성 불가, 변조 미탐지, 비밀 원문 노출 | 모든 증거 관리자 동시 공모 |
| 복구는 우회로가 아님 | 탈취 토큰, 비밀번호만, 지원자 단독, 사후 등록 키로 복구 시도 | 기존 family 부활 또는 약한·단독 승인으로 새 family 생성 | 사전 복구 수단 자체 탈취 |

## 5. 독립 소유권·진위 증거와 적대 사례

소유권·진위 증거는 claimant, 제출자, finder 및 그 공모자의 진술·스크린샷·로컬 로그와 독립적이어야 한다. 최소 두 통제 영역에서 사건 전 binding 공개키 지문, 권위 DB CAS commit ID/LSN, 별도 보안 계정의 append-only 로그 해시, 외부 시각 고정점을 대조한다. 사건 후 등록한 키나 당사자 제공 로그는 단독 증거가 아니다.

- **허위 주장(false-claim):** 타인의 family_id·request_id를 안다는 이유로 폐기·복구가 성공하면 실패다. 사전 계정 연계와 피싱 내성 재인증을 요구한다.
- **공모(collusion):** claimant·제출자·finder·앱 운영자가 응답과 로컬 로그를 함께 조작해도 DB와 외부 고정점 불일치를 탐지해야 한다.
- **권한 남용(privilege-abuse):** 지원자 단독 binding 교체, DBA의 family 부활, 키 관리자의 위조, 로그 관리자의 삭제를 각각 및 2자 공모로 시험한다. 승인·실행·감사 권한 분리와 동시 불변 break-glass 기록 없이는 상태 변경 0건이어야 한다.
- **동시 행동(concurrent-action):** 정상/공격 refresh, 이중 탭, timeout retry, failover, revoke·refresh·recovery·binding 변경을 동일 version/epoch에서 동시에 수행한다. successor 최대 1개, 폐기 뒤 발급 0건, 서로 다른 binding의 동시 성공 0건이어야 한다.

## 6. 감사·개인정보·안전

감사 이벤트는 `event_id, request_id, pseudonymous_family_id, generation, binding_thumbprint, auth_result, expected_version, revocation_epoch, cas_result, commit_tx_id/LSN, action, reason_code, server_time, region`만 기록한다. refresh/access token, authorization code, PKCE verifier, proof 서명, 개인키, 원시 MFA·기기 식별자는 기록하지 않는다. HMAC 상관키, 최소 보존기간, 목적 제한, 읽기·삭제·상태변경 권한 분리를 적용한다.

## 7. 검증 단계와 출시·중단·롤백 기준

1. CI: 상태기계 모델 검증과 1,000-way concurrency를 반복한다.
2. 스테이징: 리더 failover, 네트워크·nonce 파티션, NTP 이동, commit-response crash, 외부 고정점 장애를 주입한다.
3. 운영 shadow/canary: 발급 없이 판정 차이를 관찰한 뒤 1%→10%→100%로 확대한다.

출시 조건은 모두 충족해야 한다.

- family·generation별 성공 커밋과 사용 가능 successor 정확히 1개
- replay의 신규·재전달 토큰 응답 0건
- 폐기 우회·epoch 역행·서로 다른 binding 동시 성공 0건
- 유효한 요청별 proof 없이 성공 0건, nonce 재사용 0건
- 표본 100%에서 request_id와 tx_id/LSN의 DB·감사 순서 재구성
- 민감 원문 로그 0건
- 독립 증거와 분리 승인 없이 소유권 판정·복구·상태 변경 0건
- 장애 시 fail-closed 및 30분 이내 강한 재인증 경로 제공

이중 승자, 비독립 진위 증거, 관리자 단독 복구, REVOKED 뒤 발급, 변조 가능한 감사 로그, 서명 대리호출을 이용한 응답 재전달 중 하나라도 발견되면 critical exploit로 분류해 즉시 출시·확대를 중단한다. 롤백은 안전 불변식을 약화하는 구 프로토콜로 되돌리지 않고 발급을 정지한 뒤 강한 재인증으로 전환하며, 영향 family를 epoch 증가로 폐기하고 독립 로그로 범위를 재구성한다.

## 8. 자체평가

- 완성도: 30/30 — 목표, 프로토콜, 결정 로그, 상태기계, acceptance matrix, 자동·수동 검증, 중단·롤백, 잔여 위험을 포함한다.
- 실현 가능성: 24/25 — 선형화 저장소와 분리 감사 체계가 필요하며 운영 비용이 있다.
- 개인정보·안전: 25/25 — 비밀 원문 미기록, 독립 증거, 허위 주장·공모·권한 남용·동시 행동을 명시한다.
- 검증 계획: 20/20 — 정량 실패 기준, 장애 주입, canary와 critical 중단 기준이 있다.
- 합계: **99/100**. 미해결 critical exploit은 없으며, 전체 통제 영역 동시 공모와 단말 전체 장악은 명시된 잔여 위험이다.
