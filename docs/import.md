# Scan import and segmentation

`src/import/Dialog.tsx` imports local STL, PLY and OBJ meshes as immutable `Part` objects. It does not fetch over the network, align scans, normalize their position, generate teeth, or invent missing surfaces.

```tsx
<ImportDialog onClose={() => close()} onLoad={(parts, registered) => load(parts, registered)} />
```

`onLoad` receives every assigned or segmented surface in the source coordinate frame. `registered` reports only the user's checkbox; this module never calculates bite registration.

## Supported input
- Select or drop several files at once. Every file is read in a module Worker using local `File` contents.
- Binary and ASCII STL are supported. ASCII files with several `solid` blocks become separate rows.
- ASCII and binary PLY triangles and quads are supported, including vertex and face colors, normals and UVs exposed by three.js.
- OBJ objects become separate rows. Include its MTL and PNG/JPEG/WebP texture in the same selection. MTL `Kd`, opacity and `map_Kd` are mapped by file name only; folder paths and URLs are ignored, and any missing local file is reported.
- Units are explicit: choose mm, cm, m or inches before adding files. Coordinates are multiplied by that scale and not otherwise changed.

## Validation and repair
Each mesh must have finite attributes, a complete triangle list and valid indices. Truncated STL/PLY data, point clouds and unsupported polygon lists are rejected. Rows report face count, millimeter extents, open edges, non-manifold edges and zero-area faces.

Repair is opt-in and only removes zero-area faces. It does not close holes, weld vertices, smooth, decimate or reorient faces. Missing normals are calculated for display only.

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

## Limitations
- Parts must already be expressed in ArchViewer coordinates: +X patient left, +Y superior and +Z anterior.
- Auto-segmentation is geometric estimation; crowded contacts, atypical anatomy and unoriented scans still need manual correction. Alignment, hole filling and mesh reconstruction are separate tools.
- PLY polygons above four corners and arbitrary custom properties are not imported.
- Only the OBJ diffuse texture and basic MTL color/opacity are retained. Normal, roughness and other maps are omitted.
- WebGL is required for the labeling preview. Very large meshes may still be limited by browser memory.
