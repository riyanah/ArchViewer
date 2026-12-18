import assert from 'node:assert/strict'
import {describe, it} from 'node:test'
import {analyzeImageData, aggregateSignals, type ViewSignals} from '../src/intake/estimate'
import {buildPhotoCase, tunePlan} from '../src/intake/photoCase'
import {reference} from '../src/case'
import type {PhotoViewId} from '../src/intake/views'

function paint(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const [r, g, b] = fill(x, y)
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 255
    }
  }
  return data
}

function blankView(id: PhotoViewId, patch: Partial<ViewSignals> = {}): ViewSignals {
  return {
    id,
    width: 100,
    height: 100,
    meanLuma: 80,
    edgeDensity: 0.2,
    midlineBias: 0,
    archAspect: 1,
    ...patch,
  }
}

describe('photo geometry estimate', () => {
  it('detects patient-left midline bias from a brighter right half', () => {
    const data = paint(80, 80, (x) => (x >= 40 ? [200, 200, 200] : [40, 40, 40]))
    const view = analyzeImageData('center', data, 80, 80)
    assert.ok(view.midlineBias > 0.2, `expected positive midline bias, got ${view.midlineBias}`)
  })

  it('reports higher edge density for vertical stripes than a flat field', () => {
    const flat = analyzeImageData(
      'center',
      paint(64, 64, () => [120, 120, 120]),
      64,
      64,
    )
    // Period-4 stripes so a ±1 Sobel span crosses a luminance jump.
    const busy = analyzeImageData(
      'center',
      paint(64, 64, (x) => (Math.floor(x / 2) % 2 ? [220, 220, 220] : [20, 20, 20])),
      64,
      64,
    )
    assert.ok(busy.edgeDensity > flat.edgeDensity + 0.15, `${busy.edgeDensity} vs ${flat.edgeDensity}`)
  })

  it('aggregates crowding and keeps honest limit findings', () => {
    const views = {
      left: blankView('left', {edgeDensity: 0.3}),
      right: blankView('right', {edgeDensity: 0.1}),
      center: blankView('center', {edgeDensity: 0.55, midlineBias: 0.3}),
      top: blankView('top', {edgeDensity: 0.4, archAspect: 0.7}),
      bottom: blankView('bottom', {edgeDensity: 0.35, archAspect: 0.75}),
    }
    const signals = aggregateSignals(views)
    assert.ok(signals.crowding > 0.35)
    assert.ok(signals.midline > 0)
    assert.ok(signals.asymmetry > 0)
    assert.ok(signals.findings.some(f => /not metric|Limits/i.test(f)))
  })
})

describe('photo case plan tuning', () => {
  it('scales stages and seeds IPR with higher crowding', () => {
    const mild = aggregateSignals({
      left: blankView('left'),
      right: blankView('right'),
      center: blankView('center', {edgeDensity: 0.1}),
      top: blankView('top', {edgeDensity: 0.1}),
      bottom: blankView('bottom', {edgeDensity: 0.1}),
    })
    const severe = aggregateSignals({
      left: blankView('left', {edgeDensity: 0.5}),
      right: blankView('right', {edgeDensity: 0.5}),
      center: blankView('center', {edgeDensity: 0.7, midlineBias: -0.4}),
      top: blankView('top', {edgeDensity: 0.6, archAspect: 0.7}),
      bottom: blankView('bottom', {edgeDensity: 0.55, archAspect: 0.7}),
    })
    const base = reference()
    const mildPlan = tunePlan(base, mild)
    const severePlan = tunePlan(base, severe)
    assert.ok(severePlan.stages > mildPlan.stages)
    assert.ok(Object.keys(severePlan.ipr).length >= 6)
    assert.equal(Object.keys(mildPlan.ipr).length, 0)

    const built = buildPhotoCase(severe)
    assert.equal(built.data.illustrative, true)
    assert.ok(built.summary.some(s => /Crowding/i.test(s)))
    assert.ok(built.estimate.findings.length >= 3)
  })
})
