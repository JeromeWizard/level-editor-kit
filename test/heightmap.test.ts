import { describe, expect, it } from 'vitest'
import { heightmapGeometry } from '../src/three/map'

describe('heightmapGeometry', () => {
  it('maps the red channel to height, top image row to -z', () => {
    const pixels = [255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 51, 0, 0, 255]
    const position = heightmapGeometry(pixels, 2, 2, [10, 20], 5).attributes.position!
    const points = Array.from({ length: 4 }, (_, i) => [position.getX(i), position.getY(i), position.getZ(i)])
    expect(points).toEqual([[-5, 5, -10], [5, 0, -10], [-5, 0, 10], [5, 1, 10]])
  })
})
