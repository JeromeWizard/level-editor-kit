import * as THREE from 'three'

const RAYS = 24
const OUTER_COLOR = new THREE.Color('#a5f3fc')
const INNER_COLOR = new THREE.Color('#6ea8ff')

export function spotRays(outerAngle: number, innerAngle: number, length: number): THREE.LineSegments {
  const points: number[] = []
  const colors: number[] = []
  const line = (from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color): void => {
    points.push(...from.toArray(), ...to.toArray())
    colors.push(...color.toArray(), ...color.toArray())
  }
  const tip = new THREE.Vector3()
  const onCone = (angle: number, turn: number): THREE.Vector3 =>
    new THREE.Vector3(Math.sin(angle) * Math.cos(turn), Math.sin(angle) * Math.sin(turn), -Math.cos(angle)).multiplyScalar(length)
  for (let i = 0; i < RAYS; i++) {
    const turn = (i / RAYS) * Math.PI * 2
    const next = ((i + 1) / RAYS) * Math.PI * 2
    line(tip, onCone(outerAngle, turn), OUTER_COLOR)
    line(onCone(outerAngle, turn), onCone(outerAngle, next), OUTER_COLOR)
    line(tip, onCone(innerAngle, turn), INNER_COLOR)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const rays = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }))
  rays.raycast = () => {}
  rays.userData.ownGeometry = true
  return rays
}
