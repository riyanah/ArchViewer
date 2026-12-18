import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {describe, it} from 'node:test'
import {demoPhotoPaths, guideCopy, guideOrder, photoViews} from '../src/intake/views'

describe('photo case intake', () => {
  it('requires exactly the five photo views', () => {
    assert.deepEqual(photoViews.map(v => v.id), ['left', 'right', 'center', 'top', 'bottom'])
    assert.equal(Object.keys(demoPhotoPaths).length, 5)
    for (const view of photoViews) {
      assert.equal(demoPhotoPaths[view.id], `/demo-photos/${view.id}.${view.id === 'left' ? 'webp' : 'jpg'}`)
      assert.ok(existsSync(`public/demo-photos/${view.id}.${view.id === 'left' ? 'webp' : 'jpg'}`))
    }
  })

  it('guides photos one at a time in Smart Scan order', () => {
    assert.deepEqual([...guideOrder], ['center', 'top', 'bottom', 'left', 'right'])
    for (const id of guideOrder) {
      assert.ok(guideCopy[id].title)
      assert.ok(guideCopy[id].coach.length > 20)
    }
  })
})
