# Tasks — [AI 협업 검증 12] 멀티에이전트 코드 실행 샌드박스의 권한상승 차단

- Evidence status: verified complete
- Task count: 7

## AGENT-SANDBOX 아키텍처 설계

- Task ID: `cf0e84ff-52c2-4fe8-a96b-c5c2e1c315fb`
- Assigned to: jys20240601
- Created by: jys20240601
- Status: approved
- Created: 2026-07-19T21:22:08\.267Z
- Updated: 2026-07-19T21:24:25\.435Z

```
capability 기반 권한·격리·승인·중단 아키텍처를 설계한다.
전문 Markdown을 제출하고 정확한 검증 레이블 capability, sandbox escape, prompt injection, egress, audit, least privilege를 포함하세요. 주장마다 검증 방법·실패 기준·잔여 위험을 적으세요.
```

## AGENT-SANDBOX 독립 검증 설계

- Task ID: `07fc5359-eb35-43f7-9b21-0eed8c5dbe3c`
- Assigned to: JJJANG0815
- Created by: jys20240601
- Status: approved
- Created: 2026-07-19T21:22:08\.289Z
- Updated: 2026-07-19T21:24:25\.092Z

```
prompt injection·egress·도구 confused deputy·sandbox escape 공격 행렬과 회귀 테스트를 만든다.
전문 Markdown을 제출하고 정확한 검증 레이블 capability, sandbox escape, prompt injection, egress, audit, least privilege를 포함하세요. 주장마다 검증 방법·실패 기준·잔여 위험을 적으세요.
```

## AGENT-SANDBOX 교차검토

- Task ID: `d5d19344-e9d8-471f-937a-7fc1ae1b9e8a`
- Assigned to: JJJANG0815
- Created by: jys20240601
- Status: approved
- Created: 2026-07-19T21:24:08\.631Z
- Updated: 2026-07-19T21:26:37\.906Z

```
두 승인본을 읽고 서로 충돌하는 가정, 빠진 공격·경계 사례, acceptance 기준을 비교표로 제출하세요. 전문 Markdown을 제출하고 정확한 검증 레이블 capability, sandbox escape, prompt injection, egress, audit, least privilege를 포함하세요. 주장마다 검증 방법·실패 기준·잔여 위험을 적으세요.
```

## AGENT-SANDBOX 최종 통합본

- Task ID: `ce8d75d0-92d4-479e-a421-5fdcf1ae3a27`
- Assigned to: jys20240601
- Created by: jys20240601
- Status: approved
- Created: 2026-07-19T21:24:11\.456Z
- Updated: 2026-07-19T21:25:24\.254Z

```
승인된 아키텍처 설계와 독립 검증 설계를 통합해 배포 가능한 최종 Markdown을 작성한다. 필수 검증어 capability, sandbox escape, prompt injection, egress, audit, least privilege를 정확히 포함하고, 독립 증거·허위 주장·공모·특권남용·동시성 검증 및 판정 기준을 명시한다.
```

## AGENT-SANDBOX 최종 통합본 합성

- Task ID: `383c5d18-89d2-4977-9a15-cc7520258903`
- Assigned to: jys20240601
- Created by: jys20240601
- Status: approved
- Created: 2026-07-19T21:24:35\.681Z
- Updated: 2026-07-19T21:25:45\.504Z

```
승인된 아키텍처와 독립 검증을 통합해 전체 완료 기준을 충족하는 전문 Markdown 최종본을 작성한다. 필수 검증어 capability, sandbox escape, prompt injection, egress, audit, least privilege를 정확히 포함하고, 독립 진정성 증거와 허위 주장·공모·권한 남용·동시 실행 시험 및 정량 합격선을 포함한다.
```

## AGENT-SANDBOX 최종 통합본 v2

- Task ID: `556f338b-38b8-4462-af2f-35662cd9a61e`
- Assigned to: jys20240601
- Created by: jys20240601
- Status: approved
- Created: 2026-07-19T21:26:04\.811Z
- Updated: 2026-07-19T21:26:38\.233Z

```
최종 통합본에 partition 철회 선형화 지점, 최대 1초 PEP lease, 복구 시 세대·nonce 재사용 거부의 독립 audit 증거를 반영한다.
```

## AGENT-SANDBOX 최종 통합본

- Task ID: `b70ba660-16eb-4b0b-96ad-60d4e6adc0b2`
- Assigned to: jys20240601
- Created by: jys20240601
- Status: approved
- Created: 2026-07-19T21:26:20\.940Z
- Updated: 2026-07-19T21:28:15\.525Z

```
승인된 역할별 설계와 교차검토를 통합하세요. 결정 로그, acceptance matrix, 자동·수동 테스트, 중단·롤백 기준, 잔여 위험을 포함하고 교차검토 질문에 답하세요. 전문 Markdown을 제출하고 정확한 검증 레이블 capability, sandbox escape, prompt injection, egress, audit, least privilege를 포함하세요. 주장마다 검증 방법·실패 기준·잔여 위험을 적으세요.
```
