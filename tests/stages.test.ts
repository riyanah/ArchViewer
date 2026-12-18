import assert from 'node:assert/strict'
import {describe, it} from 'node:test'
import type {Contact} from '../src/analysis'
import {pose, reference} from '../src/case'
import {archOutline} from '../src/previewMaterials'
import {
  activeTeeth,
  previewStages, stageGhosts,
  filterContacts,
  iprTotals,
  rankContacts,
  stageMarkers,
  stageSnapshot,
  suggestIprFromContacts,
} from '../src/stages'
import type {Plan} from '../src/types'

function blankPlan(patch: Partial<Plan> = {}): Plan {
  return {
    stages: 20,
    moves: {
      11: {translation: [1, 0, 0], rotation: [0, 0, 0], pivot: [0, 0, 0], start: 0.1, end: 0.5, locked: false},
      21: {translation: [0, 0, 0], rotation: [10, 0, 0], pivot: [0, 0, 0], start: 0.4, end: 0.9, locked: false},
      12: {translation: [0, 0, 0], rotation: [0, 0, 0], pivot: [0, 0, 0], start: 0, end: 1, locked: false},
    },
    ipr: {'11:12': 0.25, '21:22': 0.15},
    iprAt: {'11:12': 0, '21:22': 0.5},
    attachments: {},
    ...patch,
  }
}

describe('stage timeline helpers', () => {
  it('lists teeth whose sequenced moves cover the current stage', () => {
    const plan = blankPlan()
    assert.deepEqual(activeTeeth(plan, 0), [])
    assert.ok(activeTeeth(plan, 4).includes('11'))
    assert.ok(activeTeeth(plan, 10).includes('21'))
    assert.ok(!activeTeeth(plan, 10).includes('12'))
  })

  it('builds move and IPR markers for the scrubber', () => {
    const marks = stageMarkers(blankPlan())
    assert.ok(marks.some(m => m.kind === 'ipr'))
    assert.ok(marks.some(m => m.kind === 'move-start'))
    assert.ok(marks.every((m, i) => i === 0 || m.stage >= marks[i - 1].stage))
  })

  it('reports IPR due and active count in a stage snapshot', () => {
    const snap = stageSnapshot(blankPlan(), 10)
    assert.ok(snap.active.includes('21'))
    assert.ok(snap.iprKeys.includes('21:22'))
    assert.equal(snap.iprMm, 0.15)
  })
})

describe('IPR and contact tooling', () => {
  it('splits IPR totals by arch on the reference dentition', () => {
    const data = reference()
    const plan: Plan = {
      ...data.plan,
      ipr: {'11:21': 0.3, '31:41': 0.2},
      iprAt: {},
    }
    const totals = iprTotals(plan, data)
    assert.equal(totals.upper, 0.3)
    assert.equal(totals.lower, 0.2)
    assert.equal(totals.count, 2)
  })

  it('suggests IPR on intersecting adjacent contacts without clearing existing amounts', () => {
    const plan = blankPlan({ipr: {'11:12': 0.4}, iprAt: {'11:12': 0.2}})
    const contacts: Contact[] = [
      {a: '11', b: '12', distance: -0.01, intersects: true, point: [0, 0, 0], kind: 'adjacent'},
      {a: '21', b: '22', distance: 0.01, intersects: false, point: [0, 0, 0], kind: 'adjacent'},
      {a: '16', b: '46', distance: -0.2, intersects: true, point: [0, 0, 0], kind: 'interarch'},
    ]
    const next = suggestIprFromContacts(plan, contacts)
    assert.equal(next.ipr['11:12'], 0.4)
    assert.ok((next.ipr['21:22'] ?? 0) >= 0.1)
    assert.equal(next.iprAt?.['11:12'], 0.2)
  })

  it('filters and ranks contacts by severity', () => {
    const contacts: Contact[] = [
      {a: '11', b: '21', distance: 0.2, intersects: false, point: [0, 0, 0], kind: 'adjacent'},
      {a: '12', b: '11', distance: -0.01, intersects: true, point: [0, 0, 0], kind: 'adjacent'},
      {a: '13', b: '12', distance: 0.02, intersects: false, point: [0, 0, 0], kind: 'adjacent'},
    ]
    assert.equal(filterContacts(contacts, 'intersect').length, 1)
    assert.equal(filterContacts(contacts, 'near').length, 1)
    assert.equal(rankContacts(contacts)[0].intersects, true)
  })
})

describe('photo preview', () => {
  it('batches an arch without losing individual ghost poses or visibility', () => {
    const data = reference()
    const teeth = data.parts.filter(p => p.kind === 'tooth' && p.arch === 'upper')
    const {mesh, update} = archOutline(teeth)
    const {index, attributes} = mesh.geometry
    let offset = 0
    teeth.forEach((part, i) => {
      for (const j of part.geometry.index!.array) {
        const vertex = index!.getX(offset++)
        assert.equal(attributes.tooth.getX(vertex), i)
        assert.equal(attributes.position.getX(vertex), part.geometry.attributes.position.getX(j))
      }
    })
    assert.equal(index!.count, offset)
    const start = pose(data, data.plan, 0)
    const end = pose(data, data.plan, data.plan.stages)
    update(start, start, 0)
    assert.equal(mesh.visible, false)
    const id = teeth[0].id
    const {current, reference: prior} = mesh.material.uniforms
    update({[id]: end[id]}, start, 2)
    assert.ok(mesh.visible)
    assert.equal(mesh.position.y, 2)
    assert.deepEqual(current.value[0], end[id])
    assert.deepEqual(prior.value[0], start[id])
    assert.equal(prior.value[1].elements[15], 0)
    update(end, start, 0)
    assert.deepEqual(prior.value[1], start[teeth[1].id])
    update(end, undefined, 0)
    assert.equal(mesh.visible, false)
  })

  it('keeps both endpoints and just two distinct middle stops on long plans', () => {
    assert.deepEqual(previewStages(0), [0])
    assert.deepEqual(previewStages(1), [0, 1])
    assert.deepEqual(previewStages(2), [0, 1, 2])
    assert.deepEqual(previewStages(15), [0, 5, 10, 15])
    assert.deepEqual(previewStages(20), [0, 7, 13, 20])
    assert.deepEqual(previewStages(1000), [0, 333, 667, 1000])
  })

  it('ghosts only moved teeth, from the immutable start even after scrubbing back', () => {
    const data = reference()
    const plan = blankPlan()
    const at = (stage: number) => pose({...data, axes: Object.fromEntries(
      Object.keys(plan.moves).map(id => [id, data.axes[id]]),
    )}, plan, stage)
    const start = at(0)
    assert.deepEqual(stageGhosts(start, at(0)), {})
    assert.deepEqual(Object.keys(stageGhosts(start, at(20))), ['11', '21'])
    assert.deepEqual(stageGhosts(start, at(20), '21'), {'21': start['21']})
    assert.deepEqual(stageGhosts(start, at(5), '21'), {})
    assert.equal(stageGhosts(start, at(5))['11'], start['11'])
    assert.deepEqual(start, at(0))
    assert.deepEqual(pose(data, plan, 5, '11'), {'11': at(5)['11']})
  })
})
