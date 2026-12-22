import * as THREE from 'three'
import { expect, it } from 'vitest'
import { frameBox } from '../src/three/thumbnail'

it.each([
  ['a cube', [1, 1, 1]],
  ['a pole', [0.1, 9, 0.1]],
  ['a fence', [40, 1, 0.1]],
  ['a lawn', [40, 0, 70]],
  ['a grain', [0.001, 0.001, 0.001]],
])('shows %s whole, filling the picture', (_, size) => {
  const camera = new THREE.PerspectiveCamera(30, 1)
  const box = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(100, 5, -50), new THREE.Vector3(...size))
  frameBox(camera, box)
  const reach = [0, 1, 2, 3, 4, 5, 6, 7].map((corner) => {
    const point = new THREE.Vector3(corner & 1 ? box.max.x : box.min.x, corner & 2 ? box.max.y : box.min.y, corner & 4 ? box.max.z : box.min.z).project(camera)
    expect(Math.abs(point.z)).toBeLessThanOrEqual(1)
    return Math.max(Math.abs(point.x), Math.abs(point.y))
  })
  expect(Math.max(...reach)).toBeLessThanOrEqual(1)
  expect(Math.max(...reach)).toBeGreaterThan(0.85)
})
