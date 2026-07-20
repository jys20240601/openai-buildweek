# GSForge observed evidence

- Observed: 2026-07-20 11:00–11:13 KST
- Public WeDig task uses sanitized evidence only.

## Repository and machine custody

- GitHub repository `jys20240601/gsforge` exists and is private.
- Default branch HEAD: `03a6edf3a8f10e42ae415f914277047c0b05b359`
- Tracked files at HEAD: 87
- Tracked paths under `converter/` or `unreal/`: 0
- The checked-out repository contains planning documents and test-gallery media, not the implementation referenced by those documents.
- A recursive read-only search on the RTX 5080 box found no `gsforge` source directory and no `GSforgeConvertRunner.cpp`.

## Four documented risks

1. `GSplatVoxelizer` array-length guard: the technical review/checklist says open, while the development log says commit `efeb85f` fixed it. Current source is unavailable, so the fix is documented but not independently verifiable.
2. `--resume` sparse validation: still listed as incomplete in the technical review and roadmap.
3. `points3D < 4` k-d tree handling: still listed as an unresolved medium risk.
4. Mip 3D filter wiring: implementation is documented, but the conversion-path connection remains listed as incomplete.

## Honest verdict

- Existing screenshots, videos, and historical pytest/UE Automation counts are evidence of prior runs, not a reproducible current test.
- The present run is **BLOCKED at source custody**, before pytest or GPU execution.
- Recovery gate: restore the exact implementation commit, record its SHA, run the smallest four regression tests, then run the broader pytest and UE Automation suites. Until then, none of the four risks should be marked passed.

