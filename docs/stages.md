# Stage timeline, IPR and contacts

Quick preview and the full workstation share the plan and rigid movement solver.

## Photo preview

- `previewStages` selects the endpoints and up to two evenly spaced, rounded intermediate ticks. The slider and playback can still sample fractional stages.
- `stageGhosts` keeps the start matrices of teeth that have moved. The WebGL shader fades in the original silhouette as each vertex moves. Isolating a tooth evaluates just its pose.
- The front view starts at zero. Playback takes five seconds for the arch at 1× and 3.2 seconds for an isolated tooth. The workstation offers 0.5×, 1× and 2× playback and **All stages** for a detailed timeline.
- In Quick preview, click a tooth to replay it. In the workstation, select it and choose **Replay tooth**. Click empty space or press Escape to leave isolation.
- **Superimpose** and **Split** use the chosen reference stage and temporarily replace **Start outline**. Closing the comparison restores the outline setting.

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
