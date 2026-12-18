# Photo → estimated geometry

Five clinical photographs (left, right, center, top, bottom) drive a **local, illustrative** plan — not a metric 3D reconstruction.

## Pipeline

1. **Intake** (`src/intake/PhotoFlow.tsx`) collects JPEG/PNG/WebP views on-device.
2. **Signals** (`src/intake/estimate.ts`) downscale each image and measure ROI luminance, edge density, midline bias, and occlusal aspect. Aggregation yields crowding, midline, arch-form, and asymmetry cues plus honest findings text.
3. **Plan tuning** (`src/intake/photoCase.ts`) starts from the fitted reference dentition and applies geometric tools (alignment, leveling, expansion, derotation, midline) scaled by those cues. Crowding also seeds anterior IPR pairs and stage count.
4. **Results** open the workstation with the tuned plan, photo strip, and a findings panel labeled illustrative / non-metric.

## Limits

- Cues are image statistics, not anatomy, cephalometrics, or CBCT.
- Tooth geometry remains the unscaled illustrative model; photos do not change mesh topology.
- IPR and stage counts are visualization seeds for research review, not clinical prescriptions.
