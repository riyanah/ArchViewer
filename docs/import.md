# Scan import and segmentation

`src/import/Dialog.tsx` imports local STL, PLY and OBJ meshes as immutable `Part` objects. It does not fetch over the network, align scans, normalize their position, generate teeth, or invent missing surfaces.

```tsx
<ImportDialog onClose={() => close()} onLoad={(parts, registered) => load(parts, registered)} />
```

`onLoad` receives every assigned or segmented surface. With auto-orient / estimate-bite enabled, meshes are transformed into the ArchViewer frame before load; otherwise they stay in the source coordinate frame. `registered` is true when the user declares a pre-aligned bite or when estimate-bite succeeds.

## Supported input
- Select or drop several files at once. Every file is read in a module Worker using local `File` contents.
- Binary and ASCII STL are supported. ASCII files with several `solid` blocks become separate rows.
- ASCII and binary PLY triangles and quads are supported, including vertex and face colors, normals and UVs exposed by three.js.
- OBJ objects become separate rows. Include its MTL and PNG/JPEG/WebP texture in the same selection. MTL `Kd`, opacity and `map_Kd` are mapped by file name only; folder paths and URLs are ignored, and any missing local file is reported.
- Units are explicit: choose mm, cm, m or inches before adding files. Coordinates are multiplied by that scale and not otherwise changed.

## Validation and repair
Each mesh must have finite attributes, a complete triangle list and valid indices. Truncated STL/PLY data, point clouds and unsupported polygon lists are rejected. Rows report face count, millimeter extents, open edges, non-manifold edges and zero-area faces.

Repair options (applied when adding files):
- **Repair zero-area faces** — drops degenerate triangles.
- **Fill boundary holes** — traces open loops, projects each to a best-fit plane, and ear-clips triangles that reuse existing vertices. Loops with more than 256 edges are skipped so large arch borders are not sealed. This does not weld, smooth or invent free-floating vertices.

Missing normals are calculated for display only.

## Assignment
Each row has an arch and one of:
- whole scan: remains a non-movable `scan` part, unless faces are segmented;
- gingiva: an `gingiva` part;
- FDI tooth: `18–28` for upper, `48–38` for lower.

An FDI number may appear only once in a case, and must belong to the selected arch.

## Face labeling
Whole scans can be segmented in the 3D editor:
- **Auto-segment** estimates crowns from occlusal tip seeds, grows regions until gingival creases, assigns FDI numbers along the arch, and labels remaining basal tissue as gingiva. Use **Auto** on a scan row or **Auto-segment crowns** in the editor. Results are undoable and intended for review, not unsupervised clinical use.
- Brush paints faces within a radius around connected faces, or a single face at radius zero.
- Fill grows from a clicked face over connected faces with the same current label, stopping where adjacent normals exceed the chosen bend.
- Erase returns faces to the unassigned scan. Undo, redo and clear apply to complete strokes.

Connectivity uses exact matching positions, so split UV/color seams still connect. Labels are stored per original face. On import each face goes to exactly one output part; original positions, colors, UVs and material groups are copied, and vertices on label borders are duplicated with identical coordinates. There are no removed faces, offsets or bridging gaps.

## Orientation and bite
On import you can:
- **Auto-orient to ArchViewer frame** — PCA maps the thin axis to Y, flips for upper/lower, and rotates so the arch opens toward +Z.
- **Estimate bite registration** — after orienting, translates midlines together and seats the lower beneath the upper with a small geometric gap. Marks the case as registered for interarch analysis.
- **Arches already registered in bite** — declare a pre-aligned pair without changing transforms.

These steps are rigid geometric estimates for visualization. They are not clinically validated bite registrations.

## Limitations
- Target frame is +X patient left, +Y superior and +Z anterior. Auto-orient assumes arch-like thickness (thin occlusogingivally); atypical meshes may need manual pre-alignment.
- Auto-segmentation is geometric estimation; crowded contacts, atypical anatomy and unoriented scans still need manual correction. Hole filling and mesh reconstruction remain separate.
- Bite seating is a rigid geometric estimate for visualization, not a clinically validated registration.
- PLY polygons above four corners and arbitrary custom properties are not imported.
- Only the OBJ diffuse texture and basic MTL color/opacity are retained. Normal, roughness and other maps are omitted.
- WebGL is required for the labeling preview. Very large meshes may still be limited by browser memory.
