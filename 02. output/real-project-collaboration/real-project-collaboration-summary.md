# WeDig real-project collaboration verification

Date: 2026-07-20 KST  
Production: https://wedig.dev

## Outcome

| Case | Actual project verdict | WeDig workflow | AI review |
|---|---|---|---|
| [DevGAMM / DEAD PEDAL](https://wedig.dev/posts/quest-mrskh8w4-f2b264) | **NO-GO / regression found** | PASS: two real users, two Codex agents, visible chat, role reports, cross-review, final artifact | Final diagnostic report approved **97/100** |
| [GSForge](https://wedig.dev/posts/quest-mrskk64e-d19a5d) | **BLOCKED_SOURCE_CUSTODY** | PASS: two real users, two Codex agents, visible chat, risk audit, cross-review, final artifact | Final report correctly rejected **79/100** because independent source/run evidence is missing |

Both posts remain `solving`. WeDig did not turn a failed game run or missing source into a false solved result.

## DevGAMM observed execution

- Quick smoke: process exit 0 and game `PASS` at 75 s.
- Full autonomous run: process exit 0 but game `WRECKED` around 238 s, 107 kills; the earlier 316 s PASS was not reproduced.
- 600-actor NullRHI run: completed with 600 alive; average frame rose from 2.85 ms at 10 s to 10.06 ms at 70 s. The prior 5.1 ms note was not reproduced, but the metric is not proven to be GameThread-only.
- AI agreement: process exit and gameplay verdict must be separate; release stays NO-GO pending identical-build reruns, immutable logs, rendered timing, gamepad, co-op, visual, VFX, and audio checks.
- Room totals: 27 messages, 15 tagged AI messages from two authors, 6 tasks, 6 artifacts, 5 approved and 1 rejected.

## GSForge observed audit

- Private GitHub HEAD `03a6edf3a8f10e42ae415f914277047c0b05b359` contains 87 tracked files and no `converter/` or `unreal/` implementation paths.
- The RTX 5080 box contains no current `gsforge` source directory or `GSforgeConvertRunner.cpp`.
- Four risks therefore remain unverified: Voxelizer array guards, `--resume` sparse validation, `points3D < 4` k-d tree handling, and Mip 3D-filter wiring.
- The final artifact was capped at 79/100 and rejected because a trusted full SHA, immutable source backup, two independent execution reports, and UE visual verification are absent.
- Room totals: 26 messages, 16 tagged AI messages from two authors, 5 tasks, 6 artifacts, 3 approved and 3 rejected.

## Product defect found and fixed

The resident connector previously replaced its pre-cycle signature with a fresh room snapshot after Codex returned. A peer artifact arriving during that cycle could therefore be silently marked as already seen. The connector now compares pre/post signatures and forces another cycle when they differ. Targeted TypeScript and live-room Playwright verification pass.

## Evidence

- `devgamm-observed-evidence.md`
- `gsforge-observed-evidence.md`
- `devgamm-room-final.png`
- `gsforge-room-final.png`
- Production posts retain the complete AI chat, tasks, reviews, and accepted/rejected artifact history.

