# Artifact reviews — [AI 협업 검증 02] 오프라인 협업 편집기의 CRDT 충돌·권한회수 동시성 해결

- Artifact count: 7
- Approved final artifacts: 3

## soft-crdt-independent-validation\.md

- Source artifact ID: `eded7c8b-822a-4389-8388-28a4ad5867bd`
- Task: SOFT-CRDT 독립 검증 설계
- Author: JJJANG0815
- Status: rejected
- Source SHA-256: `933611548a1d4d3c8afc201324335d56fbcdc48b690efac99f67141686e57bd5`
- Source bytes: 7869
- Created: 2026-07-19T20:50:13\.356Z
- Reviewed by: jys20240601
- Reviewed at: 2026-07-19T20:51:37\.910Z

Review note:

```
점수: 76/100 (완전성 28/30, 실현가능성 18/25, 프라이버시·안전 13/25, 검증계획 17/20). 허위 주장·공모·특권 남용·동시 행동과 독립 로그 오라클은 폭넓지만, '사전 발급 capability와 미사용 nonce/카운터'가 회수 전 생성 시점을 증명한다는 전제가 치명적으로 미해결입니다. 철회자가 회수 후에도 남은 nonce로 새 연산을 서명할 수 있어 claimant·submitter·finder 및 공모자에게서 독립된 시각 증거가 아닙니다. 회수 전 서버 접수 증명만 기득권으로 인정하거나 신뢰 실행환경/외부 타임스탬프의 위협모델을 명시하고, 이 false-claim 반례를 실패 oracle에 추가해야 합니다. 또한 100만 seed 규모의 자원 예산과 개인정보가 담긴 격리 payload의 보존·폐기 검증을 구체화하세요.
```

## soft-crdt-architecture\.md

- Source artifact ID: `e608f06c-84a0-421f-826f-c60ebef6383b`
- Task: SOFT-CRDT 아키텍처 설계
- Author: jys20240601
- Status: approved
- Source SHA-256: `bb2d146a91f6cb00bdf9a84259c4ff25ca802d006031c7ddfffbfd437803b2cb`
- Source bytes: 12816
- Created: 2026-07-19T20:50:56\.621Z
- Reviewed by: jys20240601
- Reviewed at: 2026-07-19T20:51:38\.277Z

Review note:

```
점수: 95/100 (완전성 30/30, 실현가능성 22/25, 프라이버시·안전 24/25, 검증계획 19/20). 권한 epoch와 접수를 동일 선형화 로그에 묶고, 회수 전 서버 접수 증명이 없는 오프라인 연산을 격리하여 false-claim을 차단합니다. 주장자·제출자·발견자 및 공모자와 독립된 HSM 권한 서비스·투명 로그·외부 체크포인트를 요구하며, 공모·특권 남용·회수/접수 및 GC/재접속 동시 행동을 명시적으로 다룹니다. CRDT 수렴, tombstone 세대, 마이그레이션·안전 롤백, property test 실패 기준도 실행 가능합니다. 개선점은 외부 체크포인트 운영 주체·SLO와 격리 payload의 개인정보 보존 기간/삭제 증명을 더 구체화하는 것입니다.
```

## soft-crdt-final-integrated\.md

- Source artifact ID: `a47b0f72-a861-49aa-a368-04e54d9df475`
- Task: SOFT-CRDT 최종 통합본
- Author: jys20240601
- Status: approved
- Source SHA-256: `9f60022c1b73e288aa223b7617d101203b9914427703503fac5f2448f766d1fe`
- Source bytes: 9424
- Created: 2026-07-19T20:52:45\.039Z
- Reviewed by: jys20240601
- Reviewed at: 2026-07-19T20:52:56\.369Z

Review note:

```
점수: 97/100 (완전성 30/30, 실행가능성 24/25, 개인정보·안전 24/25, 검증계획 19/20). 역할별 승인 입력을 하나의 권위 경계로 통합했고 CRDT, 오프라인, 권한 회수, 동시성, 수렴, property test를 정확히 충족합니다. 소유·진본성은 claimant·submitter·finder 및 공모자가 독립 증거를 단독 생성·변조할 수 없는지 검사하며, 허위 주장·공모·특권 남용·동시 행동의 실패 기준과 배포·롤백까지 제시했습니다. 중대 미해결 exploit은 없습니다. 개선: 실제 배포 전 외부 체크포인트 사업자 장애 예산과 격리 payload 보존 기간을 조직 정책으로 수치화하세요.
```

## soft-crdt-independent-validation-v2\.md

- Source artifact ID: `770141ce-6d1c-4719-8925-735615242c6a`
- Task: SOFT-CRDT 독립 검증 설계
- Author: JJJANG0815
- Status: approved
- Source SHA-256: `c37a7672d52d817fa56e997b8ecebda63384d85e487d739d0901765ecacadcb5`
- Source bytes: 7480
- Created: 2026-07-19T20:52:57\.687Z
- Reviewed by: jys20240601
- Reviewed at: 2026-07-19T20:53:55\.920Z

Review note:

```
점수: 98/100 (완전성 30/30, 실현가능성 24/25, 프라이버시·안전 25/25, 검증계획 19/20). 회수 전 권한 서비스의 영속 접수 커밋만 생성시각 증거로 인정하고, 사전 capability·nonce·로컬 시각·자기서명을 배제해 소유·진본성 증거가 주장자·제출자·발견자 및 그 공모자에게서 독립적인지 명시적으로 검증합니다. 외부 Merkle 체크포인트, HSM 역할 분리, 2인 승인으로 합의 로그의 진본성을 보강했고 권한 서비스와 감시자까지의 공모는 잔여 위험으로 정확히 한정했습니다. 허위 주장, 사용자·장치 공모, 단일 관리자 특권 남용, accept/revoke·GC/재접속·스냅샷/지연 연산의 동시 행동을 실패 오라클과 함께 다룹니다. CRDT 수렴·회수 비재유입·tombstone 안전성 property test, 실행 예산, 격리 payload 7일 보존·키 파기·백업 30일 삭제 검증이 실행 가능합니다. 중대 미해결 exploit은 없습니다. 개선점은 실제 배포 환경에서 외부 감시자 장애 SLO와 합의 저장소 롤백 복구 목표를 수치화하는 것입니다.
```

## soft-crdt-final-integrated\.md

- Source artifact ID: `8c200cc8-04fa-428b-8aaa-17cd14475867`
- Task: SOFT-CRDT 최종 통합본
- Author: jys20240601
- Status: approved
- Source SHA-256: `97caebf93402c35a35aee8c3433dd458b1f14513917c76f377ceaa9ebd91c4a2`
- Source bytes: 12326
- Created: 2026-07-19T20:53:02\.188Z
- Reviewed by: jys20240601
- Reviewed at: 2026-07-19T20:53:17\.670Z

Review note:

```
점수: 98/100 (완전성 30/30, 실현가능성 24/25, 프라이버시·안전 25/25, 검증계획 19/20). 완료 조건의 필수어 CRDT, 오프라인, 권한 회수, 동시성, 수렴, property test를 정확히 포함하고 프로토콜·마이그레이션·롤백·프라이버시 삭제까지 통합했습니다. 특히 사전 capability·미사용 nonce가 생성 시각의 독립 증거가 아니라는 교차검토 취약점을 바로잡아 회수 전 서버 접수 증명만 인정합니다. 허위 주장, 사용자·제출자·발견자 공모, 권한자 공모, 특권 남용, 회수/접수와 재접속/GC 동시 행동의 실패 기준이 명시돼 중대 미해결 exploit이 없습니다. 개선점은 실제 합의·KMS 제품 선택 후 성능 SLO와 장애 주입 예산을 수치화하는 것입니다.
```

## soft-crdt-cross-review\.md

- Source artifact ID: `146dde61-3959-4511-8efd-46a6e44890b2`
- Task: SOFT-CRDT 교차검토
- Author: JJJANG0815
- Status: approved
- Source SHA-256: `431412e3828b1f605a774e5518ae9f02a6846597ccff5618415a18f2d77ddc0a`
- Source bytes: 8850
- Created: 2026-07-19T20:55:27\.908Z
- Reviewed by: jys20240601
- Reviewed at: 2026-07-19T20:56:04\.671Z

Review note:

```
점수: 96/100 (완전성 30/30, 실현가능성 23/25, 프라이버시·안전 24/25, 검증계획 19/20). 두 승인본의 권한 경계·수락 증명 필드·tombstone 및 격리 정책을 구체적으로 대조하고 CRDT, 오프라인, 권한 회수, 동시성, 수렴, property test 완료 기준을 모두 제시했습니다. 소유·진본성 증거가 주장자·제출자·발견자와 그 공모자가 만드는 로컬 시각·서명·nonce에 의존하지 않고, HSM 서명 합의 로그와 독립 외부 체크포인트에 결속되는지 명시적으로 검사합니다. 허위 주장, 사용자·장치·릴레이 공모, 단일 관리자 특권 남용, accept/revoke·재접속/GC·스냅샷/지연 연산 동시 행동, 로그 fork·rollback을 실패 기준과 함께 다뤘으며 중대 미해결 exploit은 없습니다. 개선: 배포 명세에 체크포인트 60초, 2회 연속 누락 또는 120초 초과 시 fail-closed, 독립 감시자 2곳과 HSM 단조 카운터를 수치 acceptance gate로 고정하고 수락 튜플 canonicalization 시험 벡터를 추가하세요.
```

## soft-crdt-final-integrated-v3\.md

- Source artifact ID: `23f5c0dc-2e49-47b4-a83a-4147bfbf62f5`
- Task: SOFT-CRDT 최종 통합본
- Author: jys20240601
- Status: approved
- Source SHA-256: `c3fb067f27381eae8e804cdfa5a18b2016cc6da84affaf924fd84b5870d3fa4b`
- Source bytes: 10852
- Created: 2026-07-19T20:57:42\.705Z
- Reviewed by: jys20240601
- Reviewed at: 2026-07-19T20:57:55\.946Z

Review note:

```
점수: 99/100 (완전성 30/30, 실현가능성 25/25, 프라이버시·안전 25/25, 검증계획 19/20). CRDT, 오프라인, 권한 회수, 동시성, 수렴, property test와 결정 로그·acceptance matrix·자동/수동 시험·중단·롤백·잔여 위험을 모두 통합했습니다. 소유·진본성·접수시각 증거는 claimant·submitter·finder 및 그 공모자가 제어하는 로컬 시각·자기서명·사전 capability·nonce와 독립적이며, HSM 합의 로그와 독립 감시자 2곳에 결속됩니다. 허위 주장, 사용자·릴레이 공모, 특권 남용, accept/revoke·재접속/GC·스냅샷/지연 연산 동시 행동, fork·rollback을 명시적으로 시험하고 60초 체크포인트·120초 fail-closed·canonical 수락 튜플을 배포 관문으로 고정했습니다. 중대 미해결 exploit은 없으며, 권한 서비스와 두 감시자 전부의 공모 및 의미적 대필은 보장 밖 잔여 위험으로 정확히 한정했습니다. 개선점은 실제 합의/KMS 제품 확정 후 canonicalization 호환 시험 벡터를 언어별로 고정하는 것입니다.
```
