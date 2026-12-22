import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { loadGltf } from './gltf.js'
import { MATERIAL_EXTENSION } from '../core/content.js'
import { fitMaterial, loadMaterial } from './materials.js'
import { disposeTree } from './scene.js'

const SIZE = 320
const VIEW = new THREE.Vector3(1, 0.8, 1.3).normalize()
const VIEW_OF_FLAT = new THREE.Vector3(0.5, 2, 0.8).normalize()
const FLAT_RATIO = 0.15
const MARGIN = 1.08

let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null
let queue: Promise<unknown> = Promise.resolve()
const pictures = new Map<string, string>()

function openStudio(): NonNullable<typeof studio> {
  if (studio) return studio
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setSize(SIZE, SIZE, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  scene.environment = pmrem.fromScene(room, 0.04).texture
  scene.environmentIntensity = 0.45
  room.dispose()
  pmrem.dispose()
  const sun = new THREE.DirectionalLight(0xffffff, 1.2)
  sun.position.set(2, 4, 3)
  scene.add(sun)
  studio = { renderer, scene, camera: new THREE.PerspectiveCamera(30, 1) }
  return studio
}

export function frameBox(camera: THREE.PerspectiveCamera, box: THREE.Box3): void {
  const center = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  const isFlat = size.y <= Math.max(size.x, size.z) * FLAT_RATIO
  camera.position.copy(center).add(isFlat ? VIEW_OF_FLAT : VIEW)
  camera.lookAt(center)
  const toCamera = camera.quaternion.clone().invert()
  const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  let distance = 1e-4
  for (let corner = 0; corner < 8; corner++) {
    const { x, y, z } = new THREE.Vector3(corner & 1 ? 0.5 : -0.5, corner & 2 ? 0.5 : -0.5, corner & 4 ? 0.5 : -0.5).multiply(size).applyQuaternion(toCamera)
    distance = Math.max(distance, z + (Math.max(Math.abs(x), Math.abs(y)) * MARGIN) / slope)
  }
  camera.position.copy(center).addScaledVector(isFlat ? VIEW_OF_FLAT : VIEW, distance)
  camera.near = distance / 100
  camera.far = distance + size.length()
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

async function modelOf(url: string): Promise<THREE.Object3D> {
  if (!url.split('?')[0]!.endsWith(MATERIAL_EXTENSION)) return (await loadGltf(url)).scene
  const sphere = new THREE.SphereGeometry(1, 48, 32)
  return new THREE.Mesh(sphere, fitMaterial(await loadMaterial(url), sphere))
}

async function takePicture(url: string): Promise<string> {
  const { renderer, scene, camera } = openStudio()
  const model = await modelOf(url)
  try {
    const box = new THREE.Box3().setFromObject(model)
    if (box.isEmpty()) throw new Error(`${url} has nothing to show`)
    frameBox(camera, box)
    scene.add(model)
    renderer.render(scene, camera)
    return renderer.domElement.toDataURL()
  } finally {
    scene.remove(model)
    disposeTree(model)
  }
}

export function thumbnailOf(url: string, isWanted: () => boolean): Promise<string | null> {
  const picture = queue.then(async () => {
    if (!isWanted()) return null
    const known = pictures.get(url)
    if (known) return known
    const taken = await takePicture(url)
    pictures.set(url, taken)
    return taken
  })
  queue = picture.catch(() => {})
  return picture
}
