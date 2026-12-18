import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {describe, it} from 'node:test'
import {demoPhotoPaths, photoViews, planningSteps} from '../src/intake/views'

describe('photo case intake', () => {
  it('requires exactly the five ClinCheck-style views', () => {
    assert.deepEqual(photoViews.map(v => v.id), ['left', 'right', 'center', 'top', 'bottom'])
    assert.equal(Object.keys(demoPhotoPaths).length, 5)
    for (const view of photoViews) {
      assert.equal(demoPhotoPaths[view.id], `/demo-photos/${view.id}.${view.id === 'left' ? 'webp' : 'jpg'}`)
      assert.ok(existsSync(`public/demo-photos/${view.id}.${view.id === 'left' ? 'webp' : 'jpg'}`))
    }
  })

  it('defines a multi-step planning sequence for the loading screen', () => {
    assert.ok(planningSteps.length >= 4)
    assert.match(planningSteps.at(-1)!, /ClinCheck/i)
    assert.ok(planningSteps.some(s => /crowding|arch form/i.test(s)))
  })
})
