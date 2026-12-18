import { Color, DoubleSide, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture, Vector3 } from 'three'
import { unpack, localName, type Packet } from './decode'
import { GINGIVA, SCAN, type Assignment, type Surface } from './surface'

export interface Row extends Assignment {
  name: string
  dimensions: string
  surface: Surface
  warnings: string[]
  removed: number
  filled: number
}

export async function makeRow(packet: Packet, files: File[]): Promise<Row> {
  const { name, surface, removed, filled = 0, finishes } = packet
  const warnings = [...packet.warnings]
  const geometry = unpack(packet)
  geometry.computeBoundingBox()
  const dimensions = geometry.boundingBox!.getSize(new Vector3()).toArray().map(n => n.toFixed(2)).join(' × ') + ' mm'
  const vertexColors = geometry.hasAttribute('color')
  const maps = new Map<string, Texture>()
  const materials: MeshStandardMaterial[] = []
  for (const { name, rgb, opacity, texture } of finishes) {
    if (texture && !maps.has(texture) && geometry.hasAttribute('uv')) {
      const images = files.filter(f => localName(f.name) === texture && /\.(png|jpe?g|webp)$/i.test(f.name))
      if (images.length !== 1) warnings.push(`Missing or ambiguous texture: ${texture}`)
      else {
        try {
          const image = await createImageBitmap(images[0], { imageOrientation: 'flipY' })
          const map = new Texture(image)
          map.colorSpace = SRGBColorSpace
          map.flipY = false
          map.wrapS = map.wrapT = RepeatWrapping
          map.needsUpdate = true
          map.addEventListener('dispose', () => image.close())
          maps.set(texture, map)
        } catch {
          warnings.push(`Could not decode ${texture}`)
        }
      }
    }
    const map = texture ? maps.get(texture) : undefined
    materials.push(new MeshStandardMaterial({
      name, vertexColors, side: DoubleSide, map: map ?? null,
      color: rgb ? new Color().setRGB(...rgb, SRGBColorSpace) : 0xffffff,
      opacity: opacity ?? 1, transparent: (opacity ?? 1) < 1,
    }))
  }
  if (!materials.length && vertexColors) materials.push(new MeshStandardMaterial({ vertexColors, side: DoubleSide }))
  const stem = name.split(' · ').at(-1)!.replace(/\.(obj|ply|stl)$/i, '')
  const fdi = /^(?:(?:tooth|fdi)[\s_-]*)?([1-4][1-8])$/i.exec(stem)
  const label = fdi ? Number(fdi[1]) : /gingiva|gums?/i.test(stem) ? GINGIVA : SCAN
  const arch = (fdi ? label >= 31 : /lower|mandib/i.test(name)) ? 'lower' : 'upper'
  return { name, dimensions, surface, removed, filled, geometry, arch, label,
    material: materials.length > 1 ? materials : materials[0], warnings }
}

export function release(row: Row) {
  row.geometry.dispose()
  for (const material of [row.material].flat()) {
    if (material instanceof MeshStandardMaterial) material.map?.dispose()
    material?.dispose()
  }
}
