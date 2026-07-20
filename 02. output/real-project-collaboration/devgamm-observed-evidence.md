# DevGAMM observed evidence

- Observed: 2026-07-20 10:57–11:12 KST
- Executor: RTX 5080 LAN box through the approved `gpu.ps1` route
- Project: `C:\Users\J\Documents\Unreal Projects\DeadPedal`
- Source and private assets were not copied into WeDig.

## Quick functional smoke

- Command: `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\J\jobs\dp-smoke.ps1`
- Process exit: `0`
- Game verdict: `PASS`
- Final at 75 s: alive 45, ram 36, turret 49, spit 31, parry 24, car HP 45%, cars 1

## Full autonomous run

- Command: `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\J\jobs\dp-smokerun.ps1`
- Process exit: `0`
- Game verdict: **FAIL / no PASS marker**
- Boss phase began around 105 s.
- Final at about 238 s: `DPSYS: WRECKED`, kills 107, latest parry 12.
- This does not reproduce the earlier recorded 316 s PASS. A zero process exit is therefore not a sufficient gameplay-pass signal.

## 600-actor NullRHI stress

- Command: `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\J\jobs\dp-stress.ps1`
- Process exit: `0`
- Spawn/result: 600 alive, run completed
- Average frame: 2.85 ms at 10 s, 8.18 ms at 20 s, 8.93 ms at 30 s, 9.35 ms at 40 s, 8.72 ms at 50 s, 9.84 ms at 60 s, 10.06 ms at 70 s
- The prior note of 5.1 ms was not reproduced in this run. Because this is NullRHI, it is a game-thread regression signal, not a rendered-GPU verdict.

## Honest limits

- Physical gamepad behavior, rendered GPU frame time, visual quality, VFX, and audio were not tested.
- No root cause or fix is claimed from these three runs alone.

