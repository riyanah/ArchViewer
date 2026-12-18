import { decode, type Batch } from './decode'

self.onmessage = async ({data}: MessageEvent<Batch>) => {
  try {
    const result = await decode(data)
    const buffers = new Set<ArrayBuffer>()
    for (const m of result.meshes) {
      for (const {array} of Object.values(m.attributes)) buffers.add(array.buffer as ArrayBuffer)
      if (m.index) buffers.add(m.index.buffer as ArrayBuffer)
      for (const array of [m.surface.neighbors, m.surface.centers, m.surface.normals])
        buffers.add(array.buffer as ArrayBuffer)
    }
    self.postMessage(result, {transfer: [...buffers]})
  } catch (error) {
    self.postMessage({meshes: [], errors: [String(error)]})
  }
}
