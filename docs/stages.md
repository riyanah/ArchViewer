# Stage timeline, IPR and contacts

Helpers in `src/stages.ts` deepen ClinCheck-style scrubbing without changing the geometric solver.

## Timeline

- `activeTeeth` / `stageSnapshot` report which sequenced moves cover the current stage, what starts or ends there, and which IPR annotations are due.
- `stageMarkers` places move-start, move-end, and IPR ticks on the scrubber (capped for density).
- Time 0 is always baseline; playback still uses `progress(move, stage / stages)`.

## IPR

- `plan.ipr` remains planned reduction in mm per FDI pair (annotation only).
- Optional `plan.iprAt` stores a 0–1 timeline fraction for when that reduction is scheduled. Portable plans omit it or include it; validation accepts either.
- Inspector totals split upper/lower, support **Suggest from contacts** (intersecting or near adjacent pairs), per-pair stage schedule, and clear.
- Viewport IPR diamonds show amount and scheduled stage.

## Contacts

- Filter adjacent rows and a ranked contact list by intersection / near / open.
- Interarch intersections still require a registered bite; mesh tests are geometric, not clinical penetration depth.
