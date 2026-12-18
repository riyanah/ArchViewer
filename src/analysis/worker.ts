import { Engine } from './engine'
import type { Request, Reply } from './index'

let engine: Engine

self.onmessage = ({ data }: MessageEvent<Request>) => {
  if ('parts' in data) {
    engine = new Engine(data.parts, data.registered)
    return
  }
  const { id } = data
  try {
    const result = engine.run(data)
    const transfer = Object.values(result.distances ?? {}).map(values => values.buffer)
    self.postMessage({ id, result } satisfies Reply, { transfer })
  } catch (error) {
    self.postMessage({ id, error: String(error) } satisfies Reply)
  }
}
