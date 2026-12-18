import type { Matrix4 } from 'three'
import type { Part, XYZ } from '../types'
import type { Engine } from './engine'

export interface Contact {
  a: string
  b: string
  distance: number
  intersects: boolean
  point: XYZ
  kind: 'adjacent' | 'interarch' | 'other'
}

export interface Result {
  contacts: Contact[]
  distances?: Record<string, Float32Array>
}

export interface Snapshot extends Pick<Part, 'id' | 'arch' | 'kind'> {
  positions: Float32Array | Float64Array
  indices?: Uint32Array
}

export interface Query {
  id: number
  poses: Record<string, number[]>
  heatmap: boolean
}

export type Request = { parts: Snapshot[]; registered: boolean } | Query
export type Reply = { id: number; result: Result } | { id: number; error: string }

function snapshots(parts: Part[]) {
  const copies: Snapshot[] = []
  for (const { id, arch, kind, geometry } of parts) {
    if (kind !== 'tooth' && kind !== 'scan') continue
    const p = geometry.getAttribute('position')
    if (!p || (geometry.index?.count ?? p.count) < 3) continue
    // Copy only the attributes needed by the worker, including interleaved inputs.
    const positions =
      p.array instanceof Float64Array ? new Float64Array(p.count * 3) : new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      positions[3 * i] = p.getX(i)
      positions[3 * i + 1] = p.getY(i)
      positions[3 * i + 2] = p.getZ(i)
    }
    const indices = geometry.index ? new Uint32Array(geometry.index.array) : undefined
    copies.push({ id, arch, kind, positions, indices })
  }
  return copies
}

export class Analyzer {
  private worker?: Worker
  private local?: Promise<Engine>
  private stopped?: Error
  private nextId = 0
  private readonly pending = new Map<
    number,
    {
      resolve: (result: Result) => void
      reject: (error: Error) => void
    }
  >()

  constructor(parts: Part[], registered: boolean) {
    const copies = snapshots(parts)
    if (typeof Worker === 'undefined') {
      // Same algorithm for Node tests / non-browser hosts.
      this.local = import('./engine').then(({ Engine }) => new Engine(copies, registered))
      return
    }

    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    this.worker = worker
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const request = this.pending.get(data.id)
      this.pending.delete(data.id)
      if ('error' in data) request?.reject(new Error(data.error))
      else request?.resolve(data.result)
    }
    worker.onerror = e => this.stop(new Error(e.message || 'Analysis worker failed'))
    worker.onmessageerror = () => this.stop(new Error('Cannot decode analysis result'))
    const transfer: Transferable[] = []
    for (const part of copies) {
      transfer.push(part.positions.buffer)
      if (part.indices) transfer.push(part.indices.buffer)
    }
    worker.postMessage({ parts: copies, registered } satisfies Request, transfer)
  }

  async analyze(matrices: Record<string, Matrix4>, heatmap: boolean): Promise<Result> {
    if (this.stopped) throw this.stopped
    const poses = Object.fromEntries(Object.entries(matrices).map(([k, m]) => [k, m.toArray()]))
    const query: Query = { id: ++this.nextId, poses, heatmap }
    if (this.local) {
      const engine = await this.local
      if (this.stopped) throw this.stopped
      return engine.run(query)
    }
    return new Promise((resolve, reject) => {
      this.worker!.postMessage(query)
      this.pending.set(query.id, { resolve, reject })
    })
  }

  private stop(error: Error) {
    this.stopped = error
    this.worker?.terminate()
    this.worker = undefined
    this.local = undefined
    for (const { reject } of this.pending.values()) reject(error)
    this.pending.clear()
  }

  dispose() {
    this.stop(new Error('Analyzer disposed'))
  }
}
