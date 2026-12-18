import type { Part, Plan, XYZ } from './types'

const utf8 = new TextEncoder()
const format = 'archviewer-plan'
const maxLength = 1_000_000

function check(ok: unknown, message = 'Invalid plan data.'): asserts ok {
  if (!ok) throw new Error(message)
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

/** Hash decoded geometry, not the file representation or display attributes. */
export async function fingerprint(parts: Part[]): Promise<string> {
  const ordered = [...parts].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const manifest = []
  for (const [i, { id, arch, kind, geometry }] of ordered.entries()) {
    check(id && id !== ordered[i - 1]?.id, 'Missing or duplicate part ID.')
    const p = geometry.getAttribute('position')
    const index = geometry.getIndex()
    check(p?.itemSize === 3 && Number.isInteger(p.count), 'Invalid positions.')
    check(!index || index.itemSize === 1, 'Invalid index buffer.')
    // Canonical byte order and widths also work for interleaved attributes.
    const bytes = new Uint8Array(24 * p.count + 4 * (index?.count ?? 0))
    const view = new DataView(bytes.buffer)
    let offset = 0
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j)
      check(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'Invalid vertex.')
      view.setFloat64(offset, x || 0, true)
      view.setFloat64(offset + 8, y || 0, true)
      view.setFloat64(offset + 16, z || 0, true)
      offset += 24
    }
    if (index) {
      for (let j = 0; j < index.count; j++) {
        const value = index.getX(j)
        check(Number.isInteger(value) && value >= 0 && value < p.count, 'Invalid vertex index.')
        view.setUint32(offset, value, true)
        offset += 4
      }
    }
    manifest.push([id, arch, kind, p.count, index?.count ?? null, await sha256(bytes)])
  }
  return sha256(utf8.encode(JSON.stringify(['archviewer-baseline-v1', manifest])))
}

function checkHash(hash: string) {
  check(/^[0-9a-f]{64}$/.test(hash), 'Invalid baseline fingerprint.')
}

function record(value: unknown, keys?: string[]): asserts value is Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value))
  if (keys) check(Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)))
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function vector(value: unknown): asserts value is XYZ {
  check(Array.isArray(value) && value.length === 3 && finite(value[0]) && finite(value[1]) && finite(value[2]))
}

function validate(plan: unknown, allowed?: Set<string>): asserts plan is Plan {
  check(plan !== null && typeof plan === 'object' && !Array.isArray(plan))
  const body = plan as Record<string, unknown>
  const required = ['stages', 'moves', 'ipr', 'attachments'] as const
  check(required.every(k => Object.hasOwn(body, k)), 'Invalid plan data.')
  check(
    Object.keys(body).every(k => (required as readonly string[]).includes(k) || k === 'iprAt'),
    'Invalid plan data.',
  )
  const stages = body.stages
  const moves = body.moves
  const ipr = body.ipr
  const attachments = body.attachments
  check(finite(stages) && Number.isInteger(stages) && stages >= 1 && stages <= 1000, 'Invalid stage count.')
  const tooth = (id: string) => check(/^[1-4][1-8]$/.test(id) && (!allowed || allowed.has(id)), 'Invalid or unknown tooth ID.')
  record(moves)
  for (const [id, move] of Object.entries(moves)) {
    tooth(id)
    record(move, ['translation', 'rotation', 'pivot', 'start', 'end', 'locked'])
    vector(move.translation)
    vector(move.rotation)
    vector(move.pivot)
    const { start, end } = move
    check(finite(start) && finite(end) && 0 <= start && start < end && end <= 1, 'Invalid movement interval.')
    check(typeof move.locked === 'boolean')
  }
  // The renderer looks up one move per tooth, including stationary teeth.
  if (allowed) check(Object.keys(moves).length === allowed.size, 'Missing tooth movement.')
  record(ipr)
  for (const [pair, amount] of Object.entries(ipr)) {
    const ids = pair.split(':')
    check(ids.length === 2 && ids[0] !== ids[1] && !Object.hasOwn(ipr, `${ids[1]}:${ids[0]}`), 'Invalid IPR pair.')
    ids.forEach(tooth)
    check((Number(ids[0]) < 30) === (Number(ids[1]) < 30), 'IPR requires teeth in the same arch.')
    check(finite(amount) && amount >= 0, 'Invalid IPR amount.')
  }
  if (body.iprAt !== undefined) {
    record(body.iprAt)
    for (const [pair, at] of Object.entries(body.iprAt)) {
      const ids = pair.split(':')
      const reverse = `${ids[1]}:${ids[0]}`
      check(ids.length === 2 && ids[0] !== ids[1] && !Object.hasOwn(body.iprAt, reverse), 'Invalid IPR schedule pair.')
      // Keep the same pair orientation as planned IPR amounts when both exist.
      check(!Object.hasOwn(ipr, reverse), 'Invalid IPR schedule pair.')
      ids.forEach(tooth)
      check((Number(ids[0]) < 30) === (Number(ids[1]) < 30), 'IPR schedule requires teeth in the same arch.')
      check(finite(at) && 0 <= at && at <= 1, 'Invalid IPR schedule.')
    }
  }
  record(attachments)
  for (const [id, attachment] of Object.entries(attachments)) {
    tooth(id)
    record(attachment, ['point', 'normal'])
    vector(attachment.point)
    vector(attachment.normal)
    check(attachment.normal.some(n => n !== 0), 'Invalid attachment normal.')
  }
}

export async function encodePlan(plan: Plan, hash: string): Promise<string> {
  checkHash(hash)
  validate(plan)
  return JSON.stringify({ format, version: 1, fingerprint: hash, plan })
}

function parsePlan(text: string, hash: string, allowed?: Set<string>): Plan {
  checkHash(hash)
  check(text.length <= maxLength, 'Plan file is too large.')
  const data: unknown = JSON.parse(text)
  record(data, ['format', 'version', 'fingerprint', 'plan'])
  check(data.format === format && data.version === 1, 'Unsupported plan format or version.')
  check(data.fingerprint === hash, 'Plan does not match this baseline.')
  validate(data.plan, allowed)
  return data.plan
}

export async function decodePlan(text: string, hash: string, parts: Part[]): Promise<Plan> {
  return parsePlan(text, hash, new Set(parts.filter(p => p.kind === 'tooth').map(p => p.id)))
}

const storeName = 'plans'
const database = 'archviewer-local'

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

// Resolve only on transaction commit; a successful put can still be rolled back.
async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode)
      tx.onabort = () => reject(tx.error ?? new Error('Local storage transaction aborted.'))
      const request = action(tx.objectStore(storeName))
      tx.oncomplete = () => resolve(request.result)
    })
  } finally {
    db.close()
  }
}

function slot(hash: string) {
  checkHash(hash)
  return sha256(utf8.encode(`archviewer-local:${hash}`))
}

async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>) {
  check(password.trim(), 'A passphrase is required.')
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

function parameters(hash: string, iv: Uint8Array<ArrayBuffer>) {
  return { name: 'AES-GCM', iv, additionalData: utf8.encode(`archviewer-local-v1:${hash}`) }
}

export async function saveLocal(text: string, hash: string, password: string): Promise<void> {
  const plan = parsePlan(text, hash)
  const id = await slot(hash)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await keyFor(password, salt)
  const payload = JSON.stringify({ savedAt: new Date().toISOString(), plan })
  const ciphertext = await crypto.subtle.encrypt(parameters(hash, iv), key, utf8.encode(payload))
  await transact('readwrite', store => store.put({ version: 1, salt, iv, ciphertext }, id))
}

export async function loadLocal(hash: string, password: string): Promise<string> {
  const id = await slot(hash)
  const entry: unknown = await transact('readonly', store => store.get(id))
  check(entry !== undefined, 'No local plan for this baseline.')
  record(entry)
  const { version, salt, iv, ciphertext } = entry
  check(version === 1 && salt instanceof Uint8Array && salt.length === 16 &&
    iv instanceof Uint8Array && iv.length === 12 && ciphertext instanceof ArrayBuffer,
    'Invalid local plan record.')
  const key = await keyFor(password, salt.slice())
  let bytes: ArrayBuffer
  try {
    bytes = await crypto.subtle.decrypt(parameters(hash, iv.slice()), key, ciphertext)
  } catch {
    throw new Error('Incorrect passphrase or damaged local plan.')
  }
  const payload: unknown = JSON.parse(new TextDecoder().decode(bytes))
  record(payload, ['savedAt', 'plan'])
  validate(payload.plan)
  return encodePlan(payload.plan, hash)
}

export async function deleteLocal(hash: string): Promise<void> {
  const id = await slot(hash)
  await transact('readwrite', store => store.delete(id))
}
