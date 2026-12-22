import * as THREE from 'three'

const ROWS = 256
const ZENITH = new THREE.Color('#4f93d6')
export const HORIZON = new THREE.Color('#dcebf5')
const BELOW = new THREE.Color('#c3c9cc')

export function createSky(): THREE.DataTexture {
  const pixels = new Uint8Array(ROWS * 4)
  const color = new THREE.Color()
  for (let row = 0; row < ROWS; row++) {
    const height = (row / (ROWS - 1)) * 2 - 1
    if (height >= 0) color.lerpColors(HORIZON, ZENITH, height ** 0.6)
    else color.lerpColors(HORIZON, BELOW, Math.min(1, -height * 4))
    pixels.set([...color.convertLinearToSRGB().toArray().map((channel) => Math.round(channel * 255)), 255], row * 4)
  }
  const sky = new THREE.DataTexture(pixels, 1, ROWS)
  sky.colorSpace = THREE.SRGBColorSpace
  sky.mapping = THREE.EquirectangularReflectionMapping
  sky.magFilter = THREE.LinearFilter
  sky.minFilter = THREE.LinearFilter
  sky.needsUpdate = true
  return sky
}
