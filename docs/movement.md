# Rigid tooth movement

`src/planning.ts` operates on geometry in baseline world coordinates: +X is patient left, +Y superior, +Z anterior. It makes geometric edits for visualization. It does not prescribe treatment, estimate biological response, validate clearances or prevent intersections. Distance labels assume calibrated millimeters; on unscaled data they represent model units.

## Frames and labels

Call `frames(parts)` once per baseline. It returns `Record<string, Frame>` keyed by permanent FDI tooth ID. Non-teeth, invalid IDs, empty meshes and nonfinite bounds are skipped. Each `Frame` contains four Three.js `Vector3`s:

- `center`: center of the world-axis-aligned bounding box, not a root or anatomical landmark.
- `mesial`: horizontal tangent toward the front midline.
- `buccal`: perpendicular horizontal direction facing outward.
- `extrusion`: −Y for upper teeth, +Y for lower teeth.

The tangent uses the chord between immediately adjacent FDI centers in the same arch. With just one neighbor, its direction is blended equally with an approximate tooth-position direction. Missing, coincident or inconsistent chords (60° or more from the estimate) fall back to that estimate. This assumes an oriented case with correct tooth IDs, not an arbitrary scanner coordinate system. Frames stay fixed during playback.

`numberLabel('11', false)` returns `'11'`; `numberLabel('11', true)` returns `'#8'`. Invalid or non-tooth labels pass through unchanged.

## Moves and conversion

`blankMove()` creates an independent, unlocked zero move spanning the full timeline. `progress(move, t)` maps the normalized timeline to a linear fraction between `start` and `end`. A zero-width interval steps at its boundary. Time 0 always shows baseline, time 1 always shows the target. Locks block edits, not playback.

`matrix(frame, move, t)` maps **baseline world points** to their stage positions. Pass `t = stage / plan.stages`; never accumulate matrices from previous stages. At fraction `f`:

1. The pivot is `frame.center + move.pivot`; the offset is in world coordinates.
2. Rotate about the pivot using right-hand angles in degrees, scaled by `f`. The array is `[axial, tip, torque]`; the point experiences torque about mesial first, tip about buccal second, axial about extrusion last. All axes are fixed baseline axes.
3. Add `f` times the translation expressed in `[mesial, buccal, extrusion]`. An offset pivot can move the center even with zero translation.

`fromMatrix(frame, transform, pivot?)` accepts a **proper rigid world displacement**, not a mesh pose, scale, shear or reflection. If starting from mesh poses, use `targetWorld * inverse(baselineWorld)`. The optional `XYZ` offset defaults to `[0, 0, 0]`. The result reproduces the endpoint at `t = 1`, including with a different pivot. Rotation angles are not unique; turn counts and intermediate paths cannot be recovered. Timing and lock state default to a blank move. When editing an existing move, check its lock first, pass its pivot, and copy back only `rotation` and `translation` to retain sequencing.

## Group edits

`applyTool(plan, axes, selected, tool, amount)` returns an immutable update. Use `tools` for the exact names, units and hints. Select explicit tooth IDs; an empty selection, unknown name, zero or nonfinite amount is a no-op. Duplicate IDs count once. Each arch uses one snapshot of existing target centers, including locked teeth as references. Locks, timing, pivots, IPR, attachments and stage count are preserved.

Positive amounts have the following effects; negative values reverse direction. Amounts are per tooth, not a total change across both sides or arches.

- **Expansion** moves each side outward along X. **Midline** shifts all selected teeth toward patient left.
- **Distalization** moves opposite mesial. **Anterior retraction** moves incisors and canines toward −Z.
- **Alignment** moves along the buccal axis toward a curve interpolated from two neighbors on each side, or the adjacent midpoint if only one on each side is available. It skips gaps and endpoints.
- **Leveling** moves toward the arch's mean center height. Alignment and leveling cap each shift at the smaller of the error and the absolute amount.
- **Space closure** moves the two outermost selected teeth toward the middle along their local arch tangents. Intermediate shifts vary linearly by selected rank; a single tooth stays put. This does not measure actual gaps or compensate for locked teeth.
- **Derotation** reduces the planned axial angle toward zero by up to the given degrees. It does not infer original crown orientation.
- **Overbite** extrudes selected incisors and canines. **Overjet** shifts these teeth toward +Z in the upper arch and −Z in the lower. Neither tool measures actual bite overlap.

Run the focused tests with `node --import tsx --test tests/planning.test.ts`.
