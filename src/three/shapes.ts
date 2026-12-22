import * as THREE from 'three'

const FLAT_LIFT = 0.01
const SHAPE_COLOR = '#c8ccd4'

function standing(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  return geometry.translate(0, 0.5, 0)
}

function lying(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  return geometry.rotateX(-Math.PI / 2).translate(0, FLAT_LIFT, 0)
}

function pyramid(): THREE.BufferGeometry {
  const faceted = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).toNonIndexed().rotateY(Math.PI / 4)
  faceted.computeVertexNormals()
  return faceted
}

const GEOMETRIES: Record<string, () => THREE.BufferGeometry> = {
  shape_cube: () => standing(new THREE.BoxGeometry(1, 1, 1)),
  shape_sphere: () => standing(new THREE.SphereGeometry(0.5, 32, 16)),
  shape_cylinder: () => standing(new THREE.CylinderGeometry(0.5, 0.5, 1, 32)),
  shape_cone: () => standing(new THREE.ConeGeometry(0.5, 1, 32)),
  shape_pyramid: () => standing(pyramid()),
  shape_rectangle: () => lying(new THREE.PlaneGeometry(2, 1)),
  shape_circle: () => lying(new THREE.CircleGeometry(0.5, 48)),
  shape_triangle: () => lying(new THREE.CircleGeometry(0.5, 3, Math.PI / 2)),
}

export function shapeGeometry(typeId: string): THREE.BufferGeometry {
  const create = GEOMETRIES[typeId]
  if (!create) throw new Error(`"${typeId}" is not a built-in shape`)
  return create()
}

export function createShape(typeId: string): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ name: 'Surface', color: SHAPE_COLOR, roughness: 0.8, side: THREE.DoubleSide })
  const mesh = new THREE.Mesh(shapeGeometry(typeId), material)
  mesh.userData.ownGeometry = true
  return mesh
}
