import * as THREE from 'three'

const RAYS = 24
const CIRCLE_STEPS = 48
const ARROW_LENGTH = 2
const ARROW_HEAD = 0.25
const ARROW_OFFSETS: Array<[number, number]> = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]
const LIGHT_BLUE = new THREE.Color('#a5f3fc')
const BLUE = new THREE.Color('#6ea8ff')

type Line = [from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color]

function toObject(lines: Line[]): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines.flatMap(([from, to]) => [...from.toArray(), ...to.toArray()]), 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(lines.flatMap(([, , color]) => [...color.toArray(), ...color.toArray()]), 3))
  const object = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }))
  object.raycast = () => {}
  object.userData.ownGeometry = true
  return object
}

function turnOf(step: number, steps: number): number {
  return (step / steps) * Math.PI * 2
}

export function spotPreview(outerAngle: number, innerAngle: number, range: number): THREE.LineSegments {
  const tip = new THREE.Vector3()
  const onCone = (angle: number, turn: number): THREE.Vector3 =>
    new THREE.Vector3(Math.sin(angle) * Math.cos(turn), Math.sin(angle) * Math.sin(turn), -Math.cos(angle)).multiplyScalar(range)
  const lines: Line[] = []
  for (let i = 0; i < RAYS; i++) {
    const turn = turnOf(i, RAYS)
    lines.push([tip, onCone(outerAngle, turn), LIGHT_BLUE], [onCone(outerAngle, turn), onCone(outerAngle, turnOf(i + 1, RAYS)), LIGHT_BLUE], [tip, onCone(innerAngle, turn), BLUE])
  }
  return toObject(lines)
}

export function sunPreview(): THREE.LineSegments {
  return toObject(
    ARROW_OFFSETS.flatMap(([x, y]): Line[] => {
      const end = new THREE.Vector3(x, y, -ARROW_LENGTH)
      const barb = (side: number, up: number): Line => [end, new THREE.Vector3(x + side * ARROW_HEAD * 0.4, y + up * ARROW_HEAD * 0.4, -ARROW_LENGTH + ARROW_HEAD), LIGHT_BLUE]
      return [[new THREE.Vector3(x, y, 0), end, LIGHT_BLUE], barb(1, 0), barb(-1, 0), barb(0, 1), barb(0, -1)]
    }),
  )
}

export function pointPreview(range: number): THREE.LineSegments {
  const circles: Array<(cos: number, sin: number) => THREE.Vector3> = [
    (cos, sin) => new THREE.Vector3(cos, sin, 0),
    (cos, sin) => new THREE.Vector3(cos, 0, sin),
    (cos, sin) => new THREE.Vector3(0, cos, sin),
  ]
  return toObject(
    circles.flatMap((circle) =>
      Array.from({ length: CIRCLE_STEPS }, (_, i): Line => {
        const at = (step: number): THREE.Vector3 => circle(Math.cos(turnOf(step, CIRCLE_STEPS)), Math.sin(turnOf(step, CIRCLE_STEPS))).multiplyScalar(range)
        return [at(i), at(i + 1), LIGHT_BLUE]
      }),
    ),
  )
}
