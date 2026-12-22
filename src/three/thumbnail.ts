import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { loadGltf } from './gltf.js'
import { disposeTree } from './scene.js'

const SIZE = 192
const VIEW = new THREE.Vector3(1, 0.8, 1.3).normalize()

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

async function takePicture(url: string): Promise<string> {
  const { renderer, scene, camera } = openStudio()
  const model = (await loadGltf(url)).scene
  try {
    const box = new THREE.Box3().setFromObject(model)
    if (box.isEmpty()) throw new Error(`${url} has nothing to show`)
    const { center, radius } = box.getBoundingSphere(new THREE.Sphere())
    const distance = Math.max(radius, 1e-4) / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))
    camera.position.copy(center).addScaledVector(VIEW, distance)
    camera.near = distance / 100
    camera.far = distance * 3
    camera.lookAt(center)
    camera.updateProjectionMatrix()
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
