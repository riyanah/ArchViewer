# Surface contacts and occlusion

Create one `Analyzer(parts, registered)` from `src/analysis` per baseline case.
`await analyzer.analyze(matrices, heatmap)` returns `{ contacts, distances? }`.
Use the permanent part IDs as keys, even if the UI displays another numbering
system. Each `Matrix4` must be a rigid **baseline world → staged world** motion;
omitted entries mean identity on that call. Distances use model units (mm for
calibrated scans). Scaling, deformation and changes to the baseline require a new
analyzer. Call `dispose()` when replacing the case; pending and subsequent calls
reject.

## Which pairs appear?

- `adjacent`: every consecutive pair of present permanent teeth, including gaps
  from missing teeth. Order is patient right to left: upper 18…11, 21…28;
  lower 48…41, 31…38. No distance cutoff.
- `other`: intersecting, non-neighbor teeth within the same arch.
- `interarch`: only when `registered` is true. Report upper (`a`) versus lower
  (`b`) pairs at or below 2 mm, including intersections. An unsplit `scan`
  participates as a whole surface, including any tissue still in that scan;
  it has no inferred tooth IDs. Separate gingiva and base parts are excluded.

Each contact reports one nonnegative closest surface `distance` and a staged
world `point`: the midpoint of a closest pair, or a shared point at intersection.
Ties can have multiple valid anchors. `intersects` includes touching or coplanar
overlap, using a numerical tolerance of 1e-9 model units. A surface entirely inside
another without touching has a positive gap. The result is not penetration depth,
contact area, force, or a recommendation for enamel reduction.

## Heatmap

With `heatmap: true` and two registered arches, `distances[id]` is a `Float32Array`
in original position-attribute order for each tooth or scan. Every vertex is
measured against the nearest **triangle** on the opposing arch, without the
pair-reporting cutoff. Otherwise `distances` is absent.

The sign is local: negative when `(vertex − closest point) · opposing face normal`
is negative, positive on the outward side. It assumes outward triangle winding.
Reversed faces, open borders, sharp edges, multiple equally close faces and
overlapping shells can give misleading signs. It is not a watertight inside/outside
test. Intersections between vertices can occur without any negative vertex;
use the pair results for surface intersection.

## Execution

The browser worker receives private copies of positions and indices once.
It ignores zero-area faces, skips parts without usable triangles, and builds one
`three-mesh-bvh` tree per remaining part. Neither scene attributes nor their
indices, bounds, groups or materials are changed. The complete triangle buffer
is analyzed independently of rendering visibility, material groups and draw range.

For a pair, the worker transforms B into A's frame, descends both trees, and
prunes with conservative box-distance lower bounds. Leaf tests check vertex/face
and interior edge/edge distances and edge/face crossings. This is a floating-point
triangle-surface calculation, not a vertex sample or a box approximation.
The last result per relative transform can be reused when another tooth moves.
Heatmap queries use BVH nearest-point searches and transfer the output buffers.
Requests run serially; debounce rapidly changing poses and request heatmaps only
when needed. Hosts without `Worker` use the same engine in-process.

Run the focused tests with `node --import tsx --test tests/analysis.test.ts`.
