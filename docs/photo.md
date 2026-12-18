# Photo preview

ArchViewer uses five phone photos to adjust an illustrative reference dentition. The model is non-metric. Its individual crowns come from the bundled model, so the preview cannot establish tooth dimensions, aligner count, or treatment suitability.

## How it works

1. The guide reads each JPEG, PNG or WebP locally as it arrives and retains small image statistics. The sample button reads all five views in parallel. Completing the set opens the viewer immediately.
2. Contrast and edge density affect the size of the starting offsets. Upper and lower image proportions adjust the width of each reference arch within a small range. Brightness and side-to-side contrast affect the simulated movements. Framing and lighting can change these cues.
3. Desktop opens the full workstation. Screens up to 939 CSS pixels wide open Quick preview. Both show the front of both arches, a [short timeline](stages.md) and the start outline. Photos, findings and illustrative IPR sites appear on request. **If you continued** explains what a scan would add.
4. Fast WebGL is the default for photo cases in both views. Its vertex shader blends the three strongest fitted crown influences at each gum vertex. Playback skips the CPU tissue solve, shadow map and composite pass. Photorealistic and Clinical CAD remain available with the detailed tissue solver. Displacement coloring runs on the GPU and the split reference view can stay still during playback.
5. Contact analysis waits for the pose to settle before copying geometry to a worker. If a query is already running, only the latest pending pose is analyzed next. Results are tied to the queried pose. The photo case uses illustrative units.

## Rendering and performance

The guide starts decoding the bundled surface maps in parallel with intake. The mesh can render before they arrive. Color, fine relief and crevice shading come from the reference model. A soft shadow baked into the fitted crowns approximates the gum line and switches off when the gums are hidden. These effects add visual detail without changing the measurements or contact analysis.

Fast WebGL draws the start outline once per arch using separate matrices for each crown. The editable meshes still handle selection. Displacement coloring shares the enamel pass, so enabling it adds no extra crown draws.

Run `npm run visual` with local Chrome to exercise both intake paths. The test reports time from the sample click or fifth file change to the first WebGL draw and the following animation frame. It also measures the idle browser refresh rate, frames containing WebGL draws, 95th percentile frame time, gaps over 25 ms and median draw calls. A 60 Hz browser allows about 16.7 ms per frame. Battery saver can cap the browser at 30 Hz even on an idle page.

These measurements cover draw submission in desktop Chrome, including a narrow viewport. They exclude initial page load and vary by hardware, display settings and browser.
