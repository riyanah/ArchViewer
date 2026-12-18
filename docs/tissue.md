# Gingiva preview

Create `new Tissue(gum, teeth)` from `src/tissue.ts` once per gingiva part. Supply
immutable triangle meshes in baseline world coordinates, in millimeters with +Y
superior. Only `tooth` parts from the gum's arch participate. Keep separate base
parts static. Rebuild the instance if segmentation or the baseline changes.

Render `tissue.geometry` at the identity transform. It is a separate display clone;
indices, UVs, groups and other per-corner data remain in their original order.
Call `tissue.update(matrices)` with a `Record<string, Matrix4>` keyed by permanent
FDI ID. Each matrix maps **baseline world → stage world**, including any pivot
offset. Missing teeth contribute identity on that call, not their previous pose.
`update({})` restores the original positions and any authored normals. Changed
poses refresh normals and bounds. `tissue.dispose()` releases the display
geometry only; the caller owns the baseline meshes and materials.

## Constraints

- The solver shares displacement across duplicated positions, including unindexed
  triangle corners and UV seams. A fine grid (spacing the larger of 0.0001 mm
  and the bounding-box diagonal divided by 131071) groups coincident samples.
  It does not snap the rendered positions or close pre-existing gaps.
- At bind time, a triangle BVH measures distance `d` to each nearby crown surface,
  not its center or nearest vertex. A cubic smoothstep envelope `e(d)` is one up
  to 0.3 mm and zero from 5.5 mm. Relative weights `e(d) / (0.3² + d²)` are
  normalized across all nearby teeth, including stationary ones.
- The nearest crown's envelope sets the total strength `s`, reduced near the
  trimmed base. On gums at least 3 mm tall, the outermost 0.3 mm at maximum Y
  (upper) or minimum Y (lower) is pinned; influence fades in over the next
  1.5 mm. Thin patches have no inferred base. Nodes beyond reach stay fixed.
- At each reference point `p`, the target `b` is `s` times the weighted mean
  of `M·p − p`. Eight Jacobi passes approximate a constrained graph Laplacian:
  `u = (1 − t)b + t·mean(neighbor displacements)`, with `t = 3s(1 − s)`.
  At full contact or zero strength the target is fixed. Elsewhere each pass
  blends in at most 75% of the one-ring mean. Smoothing displacements instead
  of positions preserves rest detail. Every solve starts at `b`, so playback
  and scrubbing do not accumulate deformation.

## Performance and limits

Setup is synchronous. It builds compact adjacency and sparse tooth bindings once.
Above 20,000 shared gum nodes, queries reuse the nearest crown point sampled
at each occupied 0.45 mm cell center. Individual nodes still measure their own
distance to that point. This trades some accuracy near sharp features for fewer
BVH queries; it does not reduce the display mesh. Updates reuse typed buffers,
skip unchanged poses and perform no surface searches. Very dense scans still
cost more to load, solve, update normals and upload to the GPU.

This is a geometric visualization, not a tissue-response prediction or collision
solver. Proximity can couple nearby disconnected surfaces. The inferred base
assumes correctly oriented, trimmed data. Large or conflicting movements may
stretch or fold triangles and leave gaps or intersections.

Run `node --import tsx --test tests/tissue.test.ts` for the focused tests.
