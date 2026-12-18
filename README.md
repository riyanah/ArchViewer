# ArchViewer

ArchViewer is an open-source orthodontic research workstation for local tooth-movement planning and visualization. It is **not** clinically validated medical software. It doesn't predict biological response, root movement, treatment outcomes or the number of aligners required.

## Getting started

```sh
npm install
npm run dev      # http://127.0.0.1:5173
npm test         # numerical geometry and storage tests
npm run build    # type-check and production build
npm run visual   # Chrome renders captures/current/*.png (needs Google Chrome)
```

## Photo case flow

The app opens on a five-view clinical photo intake (left, right, center, top, bottom). After all five are submitted, a planning screen runs locally: image cues (edge density, midline bias, occlusal aspect) tune an illustrative staged plan, seed anterior IPR, and open the ClinCheck-style 3D review with a findings panel, stage scrubbing (activity markers, moving-tooth counts), and contacts/IPR tooling (suggest-from-contacts, scheduled stage, arch totals). Use **Use sample photos** to load the bundled demo set in `public/demo-photos/`, or upload your own JPEG/PNG/WebP files. Photographs remain on-device. Geometry from photos is estimated and labeled non-metric — not a clinical reconstruction. See [docs/photo.md](docs/photo.md) and [docs/stages.md](docs/stages.md).

To self-host, deploy `dist/` as static files behind HTTPS. The application uses no server-side code, analytics or remote services. Its Content Security Policy blocks network connections other than to its own origin.

## Data and coordinates

Scans load from local files (STL, PLY, OBJ with MTL/texture). Source positions, topology, colors and UVs are retained. Unit conversion happens only when the user explicitly selects it. Segmentation keeps original surface boundaries without moving or inflating geometry. Teeth use permanent FDI IDs, with optional Universal labels.

World coordinates are millimeters for imported scans: +X is patient left, +Y superior and +Z anterior. The baseline geometry is immutable. Each stage is calculated directly from it as a rigid transform. The bundled reference case is unscaled, and its measurements are labeled as units.

## Modules

| Area | Files | Notes |
| --- | --- | --- |
| Import and segmentation | `src/import/` | Local decoding, validation, optional repair, face labeling |
| Rigid planning | `src/planning.ts`, [docs/movement.md](docs/movement.md) | Six degrees of freedom, sequencing, pivots, group adjustments |
| Contact analysis | `src/analysis/`, [docs/analysis.md](docs/analysis.md) | BVH distance and intersection worker, occlusal signed distance |
| Gingiva | `src/tissue.ts`, [docs/tissue.md](docs/tissue.md) | Constrained Laplacian display deformation |
| Persistence | `src/storage.ts`, [docs/storage.md](docs/storage.md) | Portable plan JSON, encrypted IndexedDB copy |
| Rendering and interface | `src/scene.ts`, `src/main.tsx`, `src/enamel.js`, `src/finish.js` | Three.js renderer, materials, depth occlusion, React UI |

## Research limitations

- Tooth axes are estimated from crown bounds and arch neighbors. They are not anatomical axes or centers of resistance.
- Contacts are static mesh measurements. An intersection result includes exact contact and hidden subgingival surfaces; it does not report penetration depth. Interarch results require a registered bite.
- Gingival deformation and enamel appearance are visual approximations.
- Photographs are references only. Do not use them for metric reconstruction.
- No root or bone anatomy is estimated. Planned IPR, attachments and movements are user-entered geometry, not clinical approval.
- Clinical use requires independent validation, risk management and applicable regulatory clearance.

## Reference model

The sample dentition is adapted from [Human Teeth](https://www.blendswap.com/blends/view/77173) by b2przemo, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). It has been resized, repositioned, remeshed, textured and animated. Its starting arch, bite and palatal vault are illustrative. Many subgingival crown portions overlap in that model, so its contacts are not representative of a patient scan.

## License

ArchViewer source code is licensed under MIT; see `LICENSE`. Bundled model data remains under CC BY 3.0 with the attribution above. Dependencies use MIT-compatible licenses.
