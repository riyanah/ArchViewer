# Contributing

Thank you for helping improve ArchViewer.

1. Never commit patient scans, photographs, names, dates of birth or other identifiers. Use synthetic meshes or redistributable anatomy with a compatible license.
2. Keep millimeter world coordinates and the immutable baseline. Compute each stage directly from baseline geometry.
3. Add focused numerical tests for geometry changes. Run `npm test`, `npm run build` and, for visible changes, `npm run visual`. Compare the front, right, upper and lower captures before and after the change.
4. Keep estimated anatomy visibly labeled. Don't present a geometric target as a clinical prediction or safety threshold.
5. Document new dependencies, licenses, file format changes and data flows.
