import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute } from 'three'
import { decodePlan, deleteLocal, encodePlan, fingerprint, loadLocal, saveLocal } from '../src/storage'
import type { Part, Plan } from '../src/types'

function part(id: string): Part {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  geometry.setIndex([0, 1, 2])
  return { id, arch: 'upper', kind: 'tooth', geometry }
}

const plan: Plan = {
  stages: 12,
  moves: {
    11: { translation: [0.1, 0, -1], rotation: [5, 0, 0], pivot: [0, 0, 0], start: 0, end: 1, locked: false },
    12: { translation: [0, 0, 0], rotation: [0, 0, 0], pivot: [0, 0, 0], start: 0, end: 1, locked: true },
  },
  ipr: { '11:12': 0.2 },
  attachments: { 12: { point: [0, 1, 0], normal: [0, 0, 1] } },
}

test('baseline hash is independent of part order, filenames, and index integer width', async () => {
  const a = part('11'), b = part('12')
  const hash = await fingerprint([a, b])
  assert.match(hash, /^[a-f0-9]{64}$/)
  a.geometry.name = 'sensitive-name.stl'
  a.geometry.userData = { filename: 'another-name.stl' }
  a.geometry.setIndex(new Uint32BufferAttribute([0, 1, 2], 1))
  assert.equal(await fingerprint([b, a]), hash)
  assert.notEqual(await fingerprint([a, part('13')]), hash)
  b.geometry.setIndex([0, 2, 1])
  assert.notEqual(await fingerprint([a, b]), hash)
  b.geometry.setIndex([0, 1, 2])
  b.geometry.getAttribute('position').setZ(1, 0.001)
  assert.notEqual(await fingerprint([a, b]), hash)
  await assert.rejects(fingerprint([a, a]), /duplicate/)
  b.geometry.getAttribute('position').setZ(1, NaN)
  await assert.rejects(fingerprint([b]), /vertex/)
})

test('portable v1 plans round-trip only for the matching baseline and teeth', async () => {
  const parts = [part('11'), part('12')]
  const hash = await fingerprint(parts)
  const text = await encodePlan(plan, hash)
  assert.deepEqual(JSON.parse(text), { format: 'archviewer-plan', version: 1, fingerprint: hash, plan })
  assert.deepEqual(await decodePlan(text, hash, parts), plan)
  const timed = {...plan, iprAt: {'11:12': 0.25}}
  const timedText = await encodePlan(timed, hash)
  assert.deepEqual(await decodePlan(timedText, hash, parts), timed)
  await assert.rejects(decodePlan(text, await fingerprint([parts[0]]), parts), /baseline/)
  await assert.rejects(decodePlan(text, hash, [parts[0], { ...parts[1], kind: 'scan' }]), /tooth/)
  await assert.rejects(decodePlan(text.replace('"version":1', '"version":2'), hash, parts), /version/)
  await assert.rejects(decodePlan('[]', hash, parts))
  await assert.rejects(decodePlan('{', hash, parts))
  await assert.rejects(decodePlan(' '.repeat(1_000_001), hash, parts), /large/)
})

test('plan validation rejects unknown fields, invalid IDs, shapes, numbers and timing', async () => {
  const parts = [part('11'), part('12')]
  const hash = await fingerprint(parts)
  const text = await encodePlan(plan, hash)
  const envelope = JSON.parse(text)
  const move = plan.moves[11]
  for (const invalid of [
    { patient: 'name' }, { stages: 0 }, { stages: 1.2 }, { stages: 1e10 },
    { moves: [] }, { moves: { 11: move } }, { moves: { 13: move } }, { moves: { ['__proto__']: move } },
    { moves: { 11: { ...move, locked: 1 } } },
    { moves: { 11: { ...move, translation: [1, 2] } } },
    { moves: { 11: { ...move, rotation: ['1', 2, 3] } } },
    { moves: { 11: { ...move, pivot: null } } },
    { moves: { 11: { ...move, start: -1 } } },
    { moves: { 11: { ...move, start: 0.8, end: 0.4 } } },
    { ipr: { '12:11': -1 } }, { ipr: { '11:11': 1 } }, { ipr: { '11:13': 0 } },
    { ipr: { '11:12:11': 0 } }, { ipr: { '11:12': 0, '12:11': 0 } },
    { iprAt: { '11:12': 1.5 } }, { iprAt: { '12:11': 0 } },
    { attachments: { 13: plan.attachments[12] } },
    { attachments: { 12: { point: [], normal: [1, 0, 0] } } },
    { attachments: { 12: { point: [0, 0, 0], normal: [0, 0, 0] } } },
  ]) {
    const bad = JSON.stringify({ ...envelope, plan: { ...plan, ...invalid } })
    await assert.rejects(decodePlan(bad, hash, parts), JSON.stringify(invalid))
  }
  await assert.rejects(decodePlan(text.replace('0.1', '1e999'), hash, parts))
  await assert.rejects(encodePlan({ ...plan, ipr: { '11:12': NaN } }, hash))
})

// Node has WebCrypto but no IndexedDB. Fake only the request/transaction boundary.
function memoryDB() {
  type Entry = { version: number, salt: Uint8Array, iv: Uint8Array, ciphertext: ArrayBuffer }
  const records = new Map<string, Entry>()
  const store = {
    put(value: Entry, key: string) {
      records.set(key, structuredClone(value))
      return { result: key }
    },
    get: (key: string) => ({ result: structuredClone(records.get(key)) }),
    delete(key: string) {
      records.delete(key)
      return { result: undefined }
    },
  }
  const db = {
    transaction() {
      const tx = { objectStore: () => store, oncomplete: () => {} }
      queueMicrotask(() => tx.oncomplete())
      return tx
    },
    close() {},
  }
  const factory = {
    open() {
      const request = { result: db, onsuccess: () => {} }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  }
  return { records, factory }
}

test('local records use fresh salt and IV, authenticate contents and baseline, replace and delete', async t => {
  const { records, factory } = memoryDB()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous)
    else Reflect.deleteProperty(globalThis, 'indexedDB')
  })
  const hash = await fingerprint([part('11'), part('12')])
  const other = await fingerprint([part('11'), part('12'), { ...part('upper-base'), kind: 'base' }])
  const password = 'a test passphrase'
  const text = await encodePlan(plan, hash)
  await assert.rejects(saveLocal(text, hash, '  '), /passphrase/)
  await assert.rejects(saveLocal(text, other, password), /baseline/)
  assert.equal(records.size, 0)
  await saveLocal(text, hash, password)
  const [[id, first]] = records
  assert.notEqual(id, hash)
  assert.deepEqual(Object.keys(first).sort(), ['ciphertext', 'iv', 'salt', 'version'])
  assert.equal(first.salt.length, 16)
  assert.equal(first.iv.length, 12)
  assert.ok(first.ciphertext instanceof ArrayBuffer)
  assert.equal(await loadLocal(hash, password), text)
  await assert.rejects(loadLocal(hash, 'wrong'), /passphrase/)
  const updated = await encodePlan({ ...plan, stages: 8 }, hash)
  await saveLocal(updated, hash, password)
  assert.equal(records.size, 1)
  const latest = records.get(id)!
  assert.notDeepEqual(latest.iv, first.iv)
  assert.notDeepEqual(latest.salt, first.salt)
  assert.equal(await loadLocal(hash, password), updated)
  await saveLocal(await encodePlan(plan, other), other, password)
  assert.equal(records.size, 2)
  records.set(id, [...records.values()][1])
  await assert.rejects(loadLocal(hash, password), /damaged/)
  records.set(id, latest)
  new Uint8Array(latest.ciphertext)[0] ^= 1
  await assert.rejects(loadLocal(hash, password), /damaged/)
  await deleteLocal(hash)
  await assert.rejects(loadLocal(hash, password), /No local plan/)
  assert.equal(records.size, 1)
})
