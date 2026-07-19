# 최종 통합본: OAuth refresh token 회전과 동시 재사용 차단

## 1. 결정 요약

한 token family의 refresh는 선형화 가능한 권위 저장소에서 **CAS** 한 번으로 승자 하나만 허용한다. 승자는 **refresh rotation**으로 다음 세대를 만들고, 이미 소비된 세대의 **replay**는 새 토큰 없이 family를 즉시 격리한다. **device binding**은 탈취된 문자열만 가진 공격자를 막고, **PKCE**는 최초 authorization code 교환에 별도로 유지한다. 모든 판정은 비밀 원문이 없는 독립 **감사 로그**와 DB 커밋 증거로 재구성한다.

안전 우선 정책으로 동일 refresh 요청의 성공 응답을 캐시·재전달하지 않는다. 응답 유실 시 정상 사용자는 강한 재인증을 거쳐 새 family를 받는다. 이는 가용성 비용이 있지만, 토큰과 기기 키까지 탈취한 공격자에게 후속 토큰을 재노출하는 모호한 예외를 제거한다.

## 2. 위협 모델과 불변식

공격자는 refresh token만 탈취한 자, 토큰과 기기 키를 함께 장악한 자, 정상 사용자와 동시에 요청하는 자, 지원·DB·로그 권한을 남용하는 내부자, claimant·제출자·finder 및 로그 운영자와 담합한 자를 포함한다.

불변식은 다음과 같다.

1. family·generation별 활성 successor는 항상 하나 이하이다.
2. 토큰 발급은 CAS 커밋 뒤에만 일어나며 커밋 전 응답은 없다.
3. 소비된 generation은 어떤 경로에서도 다시 활성화되지 않는다.
4. revoke, recovery, binding 변경과 refresh가 동시에 실행되어도 활성 계보는 하나뿐이다.
5. 소유권·진위는 주장자나 그 공모자의 진술만으로 확정되지 않는다.
6. 로그에는 refresh token, authorization code, PKCE verifier, 개인키, MFA 원문을 남기지 않는다.

## 3. 데이터와 원자 프로토콜

서버는 refresh token 원문 대신 `HMAC(server_pepper, token)`을 저장한다. family 레코드는 `family_id, subject_id, client_id, generation, current_hash, binding_thumbprint, state, version, revoked_at`을 포함한다. pepper는 HSM/KMS로 분리하고 교체 절차를 둔다.

클라이언트는 refresh token과 기기 보안영역의 비추출 키로 만든 **device binding** 증명(DPoP 방식의 `htu, htm, iat, jti, server_nonce`)을 보낸다. IP, User-Agent, 쿠키, 임의 device_id는 보조 위험 신호일 뿐 소유 증거가 아니다. 서버 시각 허용치는 기본 ±60초로 시작해 관측 후 줄이며, `jti`와 nonce는 최소 `2 × 허용 시각 + 최대 네트워크 지연` 동안 저장해 재사용을 거부한다.

권위 저장소의 한 트랜잭션에서 다음을 수행한다.

1. issuer, client, audience, 토큰 HMAC, generation, binding 서명, nonce, family 상태를 검증한다.
2. `state='ACTIVE' AND generation=g AND version=v` 조건으로 generation·version·새 해시를 갱신한다.
3. 영향 행 수가 정확히 1인 요청만 승자다. 새 토큰은 커밋 성공 뒤 반환한다.
4. 영향 행 수가 0이고 소비된 동일 세대가 확인되면 별도 원자 전이로 `SUSPECTED_REPLAY`를 설정한다. 후속 refresh는 모두 거부한다.
5. revoke와 refresh는 동일 version을 경쟁하며 revoke를 우선한다. binding 변경과 recovery 중에는 refresh를 허용하지 않고, 성공한 강한 재인증은 기존 family를 `REVOKED`로 만든 뒤 새 family를 생성한다.

다중 리전은 family별 단일 리더 또는 합의형 선형화 저장소만 사용한다. 권위 저장소·합의 가용성이 없으면 최대 30초 이내 오류를 반환하는 fail-closed SLO를 적용하며 비동기 복제본에서 발급하지 않는다.

## 4. 상태기계와 피해 제한

`ACTIVE → SUSPECTED_REPLAY → RECOVERY_PENDING → REVOKED → REISSUED(new family)` 순서를 기본으로 한다. `REVOKED` family는 되살리지 않는다. replay 감지 시 family 전체 refresh를 중지하고, 고위험 API는 세션 상태 확인으로 access token을 즉시 차단한다. 그 밖의 access token은 5~10분의 짧은 수명으로 잔여 피해를 제한한다.

복구는 비밀번호나 기존 refresh token만으로 허용하지 않는다. 최근 피싱 내성 WebAuthn/MFA, 사전 등록 복구 수단, 서버가 보유한 계정 연계를 사용한다. 지원 담당자·승인자·실행자의 권한을 분리하고 고위험 계정은 2인 승인을 요구한다. 성공해도 이전 family를 복원하지 않고 새 binding 키와 새 family를 발급한다.

## 5. 교차검토 결과

아키텍처 설계는 상태기계와 복구 경계를 명확히 했고, 독립 검증 설계는 failover·revoke·binding 경쟁과 증거 독립성을 강화했다. 두 입력의 차이는 네트워크 재전송 처리였다. 동일 응답 재전달은 정상 UX를 개선하지만 토큰과 기기 키가 함께 탈취되거나 서명 API가 대리 호출되면 공격자와 정상 사용자를 구별할 독립 근거가 없다. 따라서 최종안은 캐시 재전달을 배제하고 강한 재인증으로 복구한다.

또한 다음 보완을 통합했다: clock skew ±60초 초기값, nonce 보존 하한, 권위 저장소 장애 시 fail-closed 30초 SLO, binding 변경 중 무발급, 독립 고정점에 대한 담합 시험.

## 6. 검증 계획과 실패 기준

| 검증 항목 | 방법 | 합격 기준 | 잔여 위험 |
|---|---|---|---|
| **PKCE** | S256 강제, verifier 없는 code 교환과 code 재사용 | 성공 0건 | 단말 전체 장악 |
| **refresh rotation** | 동일 토큰 1,000개를 barrier로 동시 호출 | 성공 응답·활성 successor 각 1개 | 응답 유실 시 재인증 비용 |
| **CAS** | 여러 인스턴스·리전·DB 연결과 리더 failover 전후 경쟁 | family·generation별 커밋 승자 1개 | 합의 저장소 결함 |
| **replay** | 승자 커밋 뒤 0ms·10ms·1s·1h 지연 재사용 | 신규 토큰 0건, family 격리 100% | 공격자가 먼저 이길 때 정상 사용자 피해 |
| **device binding** | 토큰만 복제, device_id 복제, 잘못된 htu/htm/aud/nonce, proof 재전송 | 비추출 키의 유효한 새 증명 없이는 성공 0건 | 기기 키·서명 API 동시 장악 |
| revoke 경쟁 | revoke와 refresh를 동시 1,000회 실행 | 폐기 뒤 발급 0건, 활성 계보 최대 1개 | 일시적 서비스 거부 |
| recovery/binding 경쟁 | refresh와 복구·키 변경을 동시 실행 | 기존/새 키 양쪽 동시 성공 0건 | 복구 채널 탈취 |
| **감사 로그** | 이벤트 누락·순서 변경·운영자 삭제·시각 왜곡 주입 | DB 커밋과 불일치 탐지 100%, 비밀 원문 0건 | 독립 고정점까지 장악 |

## 7. 독립 증거와 적대 사례

판정 증거는 요청 서명 검증 결과, 권위 DB의 트랜잭션 ID/LSN과 CAS 전후 version, 사건 전에 등록된 binding 공개키 지문, 별도 보안 계정의 append-only 로그 해시, 외부 시각 고정점이다. claimant·artifact 제출자·finder 및 그 공모자가 사건 뒤 만든 스크린샷, 로컬 로그, 키 등록은 독립 증거가 아니다.

- **허위 주장**: 타인이 family_id나 request_id를 추측해 폐기·복구를 요청한다. 독립 재인증과 서버 계정 연계 없이 상태가 바뀌면 실패다.
- **담합**: 사용자·앱 관리자·로그 운영자가 성공 응답과 로컬 로그를 위조한다. 독립 고정점과 DB 커밋 대조 없이 공격·소유권을 확정하면 실패다.
- **권한 남용**: 지원 담당자가 binding을 바꾸거나 DBA가 `REVOKED`를 `ACTIVE`로 되돌린다. 2인 승인 없이 성공하거나 불변 이벤트가 남지 않으면 실패다.
- **동시 행동**: 정상 사용자/공격자 refresh, 이중 탭, timeout 재시도, failover, revoke/refresh, recovery/refresh, binding 변경/refresh를 각각 1,000회 실행한다. 둘 이상의 successor, 폐기 뒤 발급, 로그와 커밋 순서 모순은 모두 실패다.

## 8. 개인정보·운영 및 출시 게이트

감사 이벤트는 `event_id, request_id, pseudonymous_family_id, generation, binding_thumbprint, auth_result, expected_version, cas_result, commit_tx_id, action, reason_code, server_time, region`만 최소 수집한다. 상관키는 별도 pepper를 사용하고 보존기간·접근권한·삭제정책을 명시한다. 보안팀은 읽기 전용이며 로그 삭제와 family 상태 변경 권한을 동시에 갖지 않는다.

출시 조건은 동시성 단일 승자, replay 발급 0건, revoke/recovery 우회 0건, 기기 키 없는 성공 0건, 샘플 100% 감사 재구성, 민감 원문 로그 0건, 독립 증거 없는 소유권·진위 판정 0건이다. 이중 승자, 비독립 증거, 관리자 단독 복구, 로그 변조 미탐지 중 하나라도 남으면 critical exploit로 보고 출시를 차단한다.
