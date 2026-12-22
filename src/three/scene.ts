import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { clone as cloneModel } from 'three/addons/utils/SkeletonUtils.js'
import type { Catalog, LevelEnvironment, LevelObject, Transform, Vec3 } from '../core/types.js'
import { lightColor } from '../core/light-color.js'
import { findType, isLight, isShape } from '../core/level.js'
import { createEnvironment, type EnvironmentView } from './environment.js'
import { loadGltf } from './gltf.js'
import { boundsOf, loadMapObject, type Bounds, type EditorMap } from './map.js'
import { materialSlotsOf, SharedMaterials, slotOfHit } from './materials.js'
import { createPlacementGhost, DEFAULT_GHOST_COLOR } from './placementGhost.js'
import { createShape, shapeGeometry } from './shapes.js'
import { createSky, HORIZON } from './sky.js'
import { pointPreview, spotPreview, sunPreview } from './lightPreview.js'

export interface PlacementRequest {
  typeId: string
  place: (position: Vec3) => void
  cancel: () => void
}

export type GizmoMode = 'select' | 'translate' | 'rotate' | 'scale'
export type GizmoAxis = 'x' | 'y' | 'z'
export type SelectHow = 'replace' | 'toggle' | 'member'

interface CameraFocus {
  fromPosition: THREE.Vector3
  fromTarget: THREE.Vector3
  toPosition: THREE.Vector3
  toTarget: THREE.Vector3
  elapsed: number
}

interface PlacedObject {
  object: THREE.Object3D | null
  signature: string
}

const FLY_SPEED = 6
const FLY_FAST = 3
const LOOK_SPEED = 0.003
const CLICK_SLOP_PX = 5
const GHOST_LIFT = 0.5
const EYE_HEIGHT = 1.6
const WALK_SPEED = 3.2
const BLANK_AREA: Bounds = { min: [-30, -30], max: [30, 30] }
const DAYLIGHT = { sky: 0.8, sun: 2.1, reflections: 0.3, background: 1 }
const DAYLIGHT_WITH_LEVEL_SUN = { sky: 0.35, sun: 0, reflections: 0.12, background: 1 }
const EVENING = { sky: 0.4, sun: 0, reflections: 0.12, background: 0.3 }
const WALK_MARGIN = 0.25
const MIN_SCALE = 0.05
const STEP_UP = 0.6
const FOCUS_S = 0.35
const FOCUS_MARGIN = 1.3
const FOCUS_MIN_DISTANCE = 0.8
const FLY_KEYS: Record<string, THREE.Vector3> = {
  KeyW: new THREE.Vector3(0, 0, -1),
  KeyS: new THREE.Vector3(0, 0, 1),
  KeyA: new THREE.Vector3(-1, 0, 0),
  KeyD: new THREE.Vector3(1, 0, 0),
  KeyE: new THREE.Vector3(0, 1, 0),
  KeyQ: new THREE.Vector3(0, -1, 0),
}

export function eventTarget(event: Event): HTMLElement | null {
  return (event.composedPath()[0] as HTMLElement | undefined) ?? null
}

export function isTypingTarget(event: Event): boolean {
  const target = eventTarget(event)
  return !!target && ((target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
}

const LIGHT_HELPER = 'LightHelper'
const LIGHT_PREVIEW = 'LightPreview'
const SPOT_PENUMBRA = 0.35
const MAX_SPOT_SHADOW_ANGLE = THREE.MathUtils.degToRad(85)
const LIGHT_NEAR = 0.1
const SUN_SHADOW_RESOLUTION = 2048
const SUN_SHADOW_RADII = [16, 32, 64, 128]
const SUN_SHADOW_DEPTH = 200
const FLOOR_COLOR = 0x7d8085
const FLOOR_SIZE = 2000

function lightHelper(color: string): THREE.Mesh {
  const helper = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), new THREE.MeshBasicMaterial({ color }))
  helper.name = LIGHT_HELPER
  helper.userData.ownGeometry = true
  return helper
}

function castShadow(light: THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight, resolution: number): void {
  light.castShadow = true
  light.shadow.mapSize.set(resolution, resolution)
  light.shadow.normalBias = 0.03
  light.shadow.bias = -0.0005
}

function createLight(object: LevelObject): THREE.Group {
  const group = new THREE.Group()
  const color = lightColor(String(object.properties.color), Number(object.properties.warmth))
  const intensity = Number(object.properties.intensity)
  const range = Number(object.properties.range)
  let preview: THREE.LineSegments
  if (object.type === 'light_point') {
    const light = new THREE.PointLight(color, intensity, range, 2)
    castShadow(light, 512)
    light.shadow.camera.near = LIGHT_NEAR
    light.shadow.camera.far = range
    light.shadow.camera.updateProjectionMatrix()
    group.add(light)
    preview = pointPreview(range)
  } else {
    const pitch = THREE.MathUtils.degToRad(Number(object.properties.pitch))
    let aimed: THREE.SpotLight | THREE.DirectionalLight
    if (object.type === 'light_sun') {
      aimed = new THREE.DirectionalLight(color, intensity)
      castShadow(aimed, SUN_SHADOW_RESOLUTION)
      preview = sunPreview()
    } else {
      const angle = THREE.MathUtils.degToRad(Number(object.properties.angle))
      const spot = new THREE.SpotLight(color, intensity, range, angle, SPOT_PENUMBRA, 2)
      castShadow(spot, 1024)
      spot.shadow.camera.near = LIGHT_NEAR
      spot.shadow.focus = Math.min(1, MAX_SPOT_SHADOW_ANGLE / angle)
      aimed = spot
      preview = spotPreview(angle, angle * (1 - SPOT_PENUMBRA), range)
    }
    aimed.position.set(0, 0, 0)
    aimed.target.position.set(0, -Math.sin(pitch), -Math.cos(pitch))
    group.add(aimed, aimed.target)
    preview.rotation.x = -pitch
  }
  preview.name = LIGHT_PREVIEW
  preview.visible = false
  group.add(preview, lightHelper(color))
  return group
}

function enableShadows(object: THREE.Object3D): void {
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    const materials: THREE.Material[] = Array.isArray(node.material) ? node.material : [node.material]
    node.castShadow = materials.some((material) => !material.transparent)
    node.receiveShadow = true
  })
}

function createFloor(): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 1, envMapIntensity: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE).rotateX(-Math.PI / 2), material)
  floor.position.y = -0.005
  floor.receiveShadow = true
  floor.raycast = () => {}
  return floor
}

function boxOf(object: THREE.Object3D): THREE.Box3 {
  return new THREE.Box3().setFromObject(object.getObjectByName(LIGHT_HELPER) ?? object)
}

function snapTo(value: number, step: number): number {
  return step > 0 ? Number((Math.round(value / step) * step).toFixed(4)) : value
}

function round(value: number): number {
  return Number(value.toFixed(4))
}

function signature(object: LevelObject, model: string): string {
  return JSON.stringify([object.type, model, object.materials ?? null, isLight(object.type) ? object.properties : null])
}

function place(target: THREE.Object3D, object: LevelObject): void {
  target.position.fromArray(object.position)
  target.rotation.set(object.rotation[0], object.rotation[1], object.rotation[2], 'YXZ')
  target.scale.fromArray(object.scale)
  target.getObjectByName(LIGHT_PREVIEW)?.scale.setScalar(1 / Math.cbrt(Math.abs(object.scale[0] * object.scale[1] * object.scale[2])))
}

function releaseObject(object: THREE.Object3D): void {
  object.removeFromParent()
  object.traverse((node) => {
    if (node instanceof THREE.Mesh || node instanceof THREE.LineSegments) {
      if (node.userData.ownGeometry) node.geometry.dispose()
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) if (material.userData.ownMaterial || node.userData.ownGeometry) material.dispose()
    }
    if (node instanceof THREE.Light) node.dispose()
  })
}

export function disposeTree(object: THREE.Object3D): void {
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    node.geometry.dispose()
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (material.userData.shared) continue
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose()
      material.dispose()
    }
  })
}

export class EditorScene {
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly renderer: THREE.WebGLRenderer
  readonly controls: OrbitControls
  private readonly container: HTMLElement
  private readonly resizeObserver: ResizeObserver
  private readonly envMap: THREE.Texture
  private readonly clock = new THREE.Clock()
  private readonly flyKeys = new Set<string>()
  private readonly propsRoot = new THREE.Group()
  private readonly placed = new Map<string, PlacedObject>()
  private readonly models = new Map<string, Promise<THREE.Object3D>>()
  private readonly ghost = createPlacementGhost()
  private readonly raycaster = new THREE.Raycaster()
  private readonly ghostRest = new THREE.Vector3()
  private readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private placement: PlacementRequest | null = null
  private bounds: Bounds | null = null
  private backdrop: THREE.Object3D | null = null
  private grid: THREE.GridHelper | null = null
  private mapToken = 0
  private terrainHidden = false
  private terrainMaterials: Record<string, string> = {}
  urlOf: (path: string) => string = (path) => path
  readonly materials = new SharedMaterials((path) => this.urlOf(path))
  private readonly floor = createFloor()
  private sunShadowArea = ''
  private readonly defaultSky = new THREE.HemisphereLight(0xd6e8ff, 0x9a9484)
  private readonly defaultSun = new THREE.DirectionalLight(0xfff0d6)
  private readonly fog = new THREE.Fog(HORIZON)
  private readonly defaultBackground = createSky()
  private environment: EnvironmentView | null = null
  private framedArea = ''
  private readonly gizmo: TransformControls
  private readonly selectionBounds = new THREE.Box3()
  private readonly selectionBox = new THREE.Box3Helper(this.selectionBounds, 0xffc94d)
  private selectedIds: readonly string[] = []
  private readonly pivot = new THREE.Object3D()
  private groupDrag: Array<{ id: string; object: THREE.Object3D; relative: THREE.Matrix4 }> = []
  private marquee: { x: number; y: number; box: HTMLDivElement } | null = null
  private hiddenIds = new Set<string>()
  private gizmoMode: GizmoMode = 'translate'
  private gizmoAxis: GizmoAxis | null = null
  private gizmoDragging = false
  private pressAt: { x: number; y: number } | null = null
  private focus: CameraFocus | null = null
  private translationSnap = 0.1
  private rotationSnap = 0
  private flying = false
  private walking = false
  private readonly cameraBeforeWalk = { position: new THREE.Vector3(), target: new THREE.Vector3() }
  private frameId = 0
  onSelect: (id: string | null, how: SelectHow) => void = () => {}
  onBoxSelect: (ids: string[], additive: boolean) => void = () => {}
  onTransformMany: (updates: Array<{ id: string; transform: Transform }>) => void = () => {}
  onError: (message: string) => void = () => {}
  onMaterials: (id: string, slots: string[]) => void = () => {}
  onWalkEnd: () => void = () => {}
  onQuickAdd: (at: { x: number; y: number }, point: Vec3 | null) => void = () => {}

  constructor(container: HTMLElement, public catalog: Catalog) {
    this.container = container
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.05, 200)
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.domElement.style.display = 'block'
    container.appendChild(this.renderer.domElement)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.1
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null }
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02

    this.defaultSun.position.set(6, 12, 8)
    castShadow(this.defaultSun, SUN_SHADOW_RESOLUTION)
    this.scene.add(this.defaultSky, this.defaultSun, this.defaultSun.target, this.floor)
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    this.envMap = pmrem.fromScene(room, 0.04).texture
    room.dispose()
    pmrem.dispose()
    this.useDefaultSky()
    this.updateDefaultLighting()

    this.propsRoot.name = 'LevelObjects'
    this.ghost.root.visible = false
    this.selectionBox.visible = false
    this.selectionBox.raycast = () => {}
    this.gizmo = new TransformControls(this.camera, this.renderer.domElement)
    this.gizmo.addEventListener('dragging-changed', this.onGizmoDragging)
    this.gizmo.addEventListener('objectChange', this.onGizmoChange)
    this.scene.add(this.propsRoot, this.ghost.root, this.selectionBox, this.pivot, this.gizmo.getHelper())

    const el = this.renderer.domElement
    el.addEventListener('pointerdown', this.onPlacePointerDown, { capture: true })
    el.addEventListener('pointerdown', this.onMarqueePointerDown, { capture: true })
    el.addEventListener('pointerdown', this.onPointerDown)
    el.addEventListener('pointermove', this.onPointerMove)
    el.addEventListener('pointerup', this.onPointerUp)
    el.addEventListener('dblclick', this.onDoubleClick)
    el.addEventListener('lostpointercapture', this.onLostPointerCapture)
    el.addEventListener('contextmenu', this.onContextMenu)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    document.addEventListener('pointerlockchange', this.onPointerLockChange)
    document.addEventListener('pointerlockerror', this.onPointerLockError)
    document.addEventListener('mousemove', this.onWalkLook)
    this.resizeObserver = new ResizeObserver(() => this.onResize())
    this.resizeObserver.observe(container)
    this.onResize()
    this.animate()
  }

  get mapBounds(): Bounds | null {
    return this.bounds
  }

  async setMap(map: EditorMap | null): Promise<void> {
    const token = ++this.mapToken
    if (!map) return this.showGround(null, null)
    let object: THREE.Object3D
    let bounds: Bounds
    try {
      object = await loadMapObject(map.source)
      bounds = map.bounds ?? boundsOf(object)
    } catch (error) {
      if (token !== this.mapToken) return
      this.showGround(null, null)
      throw error
    }
    if (token !== this.mapToken) return disposeTree(object)
    this.showGround(object, bounds, map.gridSize)
    await this.setTerrainMaterials(this.terrainMaterials)
  }

  async setTerrainMaterials(materials: Record<string, string>): Promise<void> {
    this.terrainMaterials = materials
    if (this.backdrop) await this.applyMaterials(this.backdrop, materials)
  }

  private async applyMaterials(object: THREE.Object3D, materials: Record<string, string>): Promise<void> {
    try {
      await this.materials.apply(object, materials)
    } catch (error) {
      this.onError(error instanceof Error ? error.message : String(error))
    }
  }

  private showGround(backdrop: THREE.Object3D | null, bounds: Bounds | null, cell = 1): void {
    if (this.backdrop) {
      this.scene.remove(this.backdrop)
      disposeTree(this.backdrop)
    }
    if (this.grid) {
      this.scene.remove(this.grid)
      this.grid.dispose()
    }
    this.backdrop = backdrop
    this.bounds = bounds
    this.floor.visible = backdrop === null
    this.refreshShadows()
    if (backdrop) {
      backdrop.visible = !this.terrainHidden
      enableShadows(backdrop)
      this.scene.add(backdrop)
    }
    const { min, max } = bounds ?? BLANK_AREA
    const reach = Math.max(max[0] - min[0], max[1] - min[1])
    this.grid = new THREE.GridHelper(reach, Math.max(1, Math.round(reach / cell)), 0x14171d, 0x14171d)
    this.grid.material.transparent = true
    this.grid.material.opacity = 0.18
    this.grid.position.set((min[0] + max[0]) / 2, 0.01, (min[1] + max[1]) / 2)
    this.grid.raycast = () => {}
    this.scene.add(this.grid)
    const area = JSON.stringify([min, max])
    if (area === this.framedArea || (!bounds && this.framedArea)) return
    this.framedArea = area
    this.focus = null
    this.camera.far = Math.max(200, reach * 4)
    this.camera.updateProjectionMatrix()
    this.controls.target.set((min[0] + max[0]) / 2, 0, (min[1] + max[1]) / 2)
    this.camera.position.set(this.controls.target.x + reach * 0.4, reach * 0.6, this.controls.target.z + reach * 0.4)
    this.controls.update()
  }

  setTerrainHidden(hidden: boolean): void {
    this.terrainHidden = hidden
    if (this.backdrop) this.backdrop.visible = !hidden
    this.refreshShadows()
  }

  private useDefaultSky(): void {
    this.scene.background = this.defaultBackground
    this.scene.fog = this.fog
    this.scene.environment = this.envMap
  }

  setEnvironment(settings: LevelEnvironment | null): void {
    if (settings && this.environment) this.environment.apply(settings)
    else if (settings) {
      this.environment = createEnvironment(this.scene, this.renderer, settings)
      castShadow(this.environment.sun, SUN_SHADOW_RESOLUTION)
      this.scene.background = null
    } else if (this.environment) {
      this.environment.dispose()
      this.environment = null
      this.useDefaultSky()
    }
    this.updateDefaultLighting()
  }

  syncObjects(objects: readonly LevelObject[]): void {
    const ids = new Set(objects.map((o) => o.id))
    for (const [id, entry] of this.placed) {
      if (ids.has(id)) continue
      if (entry.object) releaseObject(entry.object)
      this.placed.delete(id)
    }
    this.updateDefaultLighting()
    for (const object of objects) {
      const sig = signature(object, findType(this.catalog, object.type).model)
      const entry = this.placed.get(object.id)
      if (entry && entry.signature === sig) {
        if (entry.object) place(entry.object, object)
        continue
      }
      if (entry?.object) releaseObject(entry.object)
      const next: PlacedObject = { object: null, signature: sig }
      this.placed.set(object.id, next)
      this.loadPlaced(object, next).catch((error: unknown) => {
        if (this.placed.get(object.id) === next) this.placed.delete(object.id)
        this.onError(`${object.id}: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
    this.attachSelection()
  }

  private model(url: string): Promise<THREE.Object3D> {
    let model = this.models.get(url)
    if (!model) {
      model = loadGltf(url).then((gltf) => gltf.scene)
      model.catch(() => this.models.delete(url))
      this.models.set(url, model)
    }
    return model
  }

  private async createObject(object: LevelObject): Promise<THREE.Object3D> {
    if (isLight(object.type)) return createLight(object)
    if (isShape(object.type)) {
      const shape = createShape(object.type)
      if (object.materials) await this.applyMaterials(shape, object.materials)
      return shape
    }
    const url = findType(this.catalog, object.type).model
    const model = cloneModel(await this.model(url))
    if (object.materials) await this.applyMaterials(model, object.materials)
    return model
  }

  private async loadPlaced(level: LevelObject, entry: PlacedObject): Promise<void> {
    const object = await this.createObject(level)
    if (this.placed.get(level.id) !== entry) return releaseObject(object)
    object.name = level.id
    object.userData.levelObjectId = level.id
    object.userData.light = isLight(level.type)
    if (!isLight(level.type)) enableShadows(object)
    place(object, level)
    object.visible = !this.hiddenIds.has(level.id)
    entry.object = object
    this.propsRoot.add(object)
    this.updateDefaultLighting()
    if (!isLight(level.type)) this.onMaterials(level.id, materialSlotsOf(object))
    if (this.selectedIds.includes(level.id)) this.attachSelection()
  }

  setHidden(ids: readonly string[]): void {
    this.hiddenIds = new Set(ids)
    for (const [id, { object }] of this.placed) if (object) object.visible = !this.hiddenIds.has(id)
    this.updateDefaultLighting()
  }

  private refreshShadows(): void {
    this.sunShadowArea = ''
    this.renderer.shadowMap.needsUpdate = true
  }

  private aimSunShadows(): void {
    const placedSuns = [...this.placed.values()].flatMap(({ object }) => object?.children.filter((child) => child instanceof THREE.DirectionalLight) ?? [])
    const ownSun = this.environment?.sun ?? (this.defaultSun.visible ? this.defaultSun : null)
    const suns = ownSun ? [ownSun, ...placedSuns] : placedSuns
    if (!suns.length) return
    const roaming = this.flying || this.walking
    const distance = this.camera.position.distanceTo(this.controls.target)
    const radius = roaming ? 64 : (SUN_SHADOW_RADII.find((r) => r >= distance * 1.5) ?? SUN_SHADOW_RADII.at(-1)!)
    const step = radius / 4
    const center = (roaming ? this.camera.position : this.controls.target).clone().divideScalar(step).round().multiplyScalar(step)
    const area = JSON.stringify([radius, center])
    if (area === this.sunShadowArea) return
    this.sunShadowArea = area
    for (const sun of suns) {
      const camera = sun.shadow.camera
      sun.updateWorldMatrix(true, false)
      sun.target.updateWorldMatrix(true, false)
      camera.position.setFromMatrixPosition(sun.matrixWorld)
      camera.lookAt(new THREE.Vector3().setFromMatrixPosition(sun.target.matrixWorld))
      camera.updateMatrixWorld()
      const { x, y, z } = center.clone().applyMatrix4(camera.matrixWorldInverse)
      camera.left = x - radius
      camera.right = x + radius
      camera.bottom = y - radius
      camera.top = y + radius
      camera.near = -z - radius - SUN_SHADOW_DEPTH
      camera.far = -z + radius + SUN_SHADOW_DEPTH
      camera.updateProjectionMatrix()
      sun.shadow.normalBias = (radius * 2 * 1.5) / SUN_SHADOW_RESOLUTION
    }
    this.renderer.shadowMap.needsUpdate = true
  }

  private updateDefaultLighting(): void {
    this.refreshShadows()
    this.defaultSky.visible = !this.environment
    this.defaultSun.visible = !this.environment
    if (this.environment) return
    const lights = [...this.placed.values()].flatMap(({ object }) => (object?.visible && object.userData.light ? [object] : []))
    const hasSun = lights.some((light) => light.children.some((child) => child instanceof THREE.DirectionalLight))
    const ambience = hasSun ? DAYLIGHT_WITH_LEVEL_SUN : lights.length ? EVENING : DAYLIGHT
    this.defaultSky.intensity = ambience.sky
    this.defaultSun.intensity = ambience.sun
    this.defaultSun.visible = ambience.sun > 0
    this.scene.environmentIntensity = ambience.reflections
    this.scene.backgroundIntensity = ambience.background
    this.fog.color.copy(HORIZON).multiplyScalar(ambience.background)
  }

  private showLightPreviews(ids: readonly string[]): void {
    for (const [id, { object }] of this.placed) {
      const preview = object?.getObjectByName(LIGHT_PREVIEW)
      if (preview) preview.visible = ids.includes(id)
    }
  }

  select(ids: readonly string[]): void {
    this.selectedIds = ids
    this.attachSelection()
  }

  setGizmoMode(mode: GizmoMode, axis: GizmoAxis | null): void {
    this.gizmoMode = mode
    this.gizmoAxis = axis
    if (mode !== 'select') {
      this.gizmo.setMode(mode)
      this.gizmo.showX = axis === null || axis === 'x'
      this.gizmo.showY = axis === null || axis === 'y'
      this.gizmo.showZ = axis === null || axis === 'z'
    }
    this.applyRotationSnap()
    this.attachSelection()
  }

  setSnaps(translation: number, rotationDegrees: number, scale: number): void {
    this.translationSnap = translation
    this.gizmo.setTranslationSnap(translation > 0 ? translation : null)
    this.rotationSnap = THREE.MathUtils.degToRad(rotationDegrees)
    this.gizmo.setScaleSnap(scale > 0 ? scale : null)
    this.applyRotationSnap()
  }

  private applyRotationSnap(): void {
    this.gizmo.setRotationSnap(this.gizmoAxis !== 'y' && this.rotationSnap > 0 ? this.rotationSnap : null)
  }

  private selectedObjects(): Array<{ id: string; object: THREE.Object3D }> {
    return this.selectedIds.flatMap((id) => {
      const object = this.placed.get(id)?.object
      return object ? [{ id, object }] : []
    })
  }

  private updateSelectionBox(): void {
    this.refreshShadows()
    const selected = this.selectedObjects()
    this.selectionBounds.makeEmpty()
    for (const { object } of selected) this.selectionBounds.union(boxOf(object))
    this.selectionBox.visible = selected.length > 0
  }

  private attachSelection(): void {
    if (this.walking) return
    this.updateSelectionBox()
    this.showLightPreviews(this.selectedIds)
    const selected = this.selectedObjects()
    if (selected.length === 1 && this.gizmoMode !== 'select') this.gizmo.attach(selected[0]!.object)
    else if (selected.length > 1 && this.gizmoMode !== 'select' && this.gizmoMode !== 'scale') {
      const center = this.selectionBounds.getCenter(new THREE.Vector3())
      this.pivot.position.set(center.x, this.selectionBounds.min.y, center.z)
      this.pivot.rotation.set(0, 0, 0)
      this.pivot.updateMatrixWorld()
      this.gizmo.attach(this.pivot)
    } else this.gizmo.detach()
  }

  private updateOrbitEnabled(): void {
    this.controls.enabled = !this.flying && !this.gizmoDragging && !this.marquee
  }

  private readonly onGizmoDragging = (event: { value: unknown }): void => {
    this.gizmoDragging = event.value === true
    this.updateOrbitEnabled()
    if (this.selectedIds.length > 1) {
      this.dragGroup()
      return
    }
    const selected = this.selectedObjects()[0]
    if (!selected || this.gizmoDragging) return
    this.onTransformMany([{ id: selected.id, transform: this.clampedTransform(selected.object) }])
  }

  private dragGroup(): void {
    if (this.gizmoDragging) {
      const toPivot = this.pivot.matrixWorld.clone().invert()
      this.groupDrag = this.selectedObjects().map(({ id, object }) => ({ id, object, relative: toPivot.clone().multiply(object.matrixWorld) }))
      return
    }
    const moved = this.groupDrag
    this.groupDrag = []
    this.onTransformMany(moved.map(({ id, object }) => ({ id, transform: this.clampedTransform(object) })))
    this.attachSelection()
  }

  private moveGroup(): void {
    if (this.gizmoMode === 'rotate' && this.gizmoAxis === 'y') {
      const yaw = new THREE.Euler().setFromQuaternion(this.pivot.quaternion, 'YXZ').y
      this.pivot.rotation.set(0, this.rotationSnap > 0 ? Math.round(yaw / this.rotationSnap) * this.rotationSnap : yaw, 0)
    }
    this.pivot.updateMatrixWorld()
    const fromRoot = this.propsRoot.matrixWorld.clone().invert().multiply(this.pivot.matrixWorld)
    for (const { object, relative } of this.groupDrag) {
      fromRoot.clone().multiply(relative).decompose(object.position, object.quaternion, object.scale)
      object.rotation.setFromQuaternion(object.quaternion, 'YXZ')
      object.updateMatrixWorld()
    }
    this.updateSelectionBox()
  }

  private readonly onGizmoChange = (): void => {
    if (this.selectedIds.length > 1) {
      if (this.groupDrag.length) this.moveGroup()
      return
    }
    const object = this.selectedObjects()[0]?.object
    if (!object) return
    if (this.gizmoMode === 'scale') object.scale.max(new THREE.Vector3(MIN_SCALE, MIN_SCALE, MIN_SCALE))
    if (this.gizmoMode === 'rotate' && this.gizmoAxis === 'y') {
      const euler = new THREE.Euler().setFromQuaternion(object.quaternion, 'YXZ')
      const yaw = this.rotationSnap > 0 ? Math.round(euler.y / this.rotationSnap) * this.rotationSnap : euler.y
      object.rotation.set(euler.x, yaw, euler.z, 'YXZ')
    }
    this.updateSelectionBox()
  }

  private clampedTransform(object: THREE.Object3D): Transform {
    const euler = new THREE.Euler().setFromQuaternion(object.quaternion, 'YXZ')
    const x = this.bounds ? THREE.MathUtils.clamp(object.position.x, this.bounds.min[0], this.bounds.max[0]) : object.position.x
    const z = this.bounds ? THREE.MathUtils.clamp(object.position.z, this.bounds.min[1], this.bounds.max[1]) : object.position.z
    return {
      position: [round(x), round(object.position.y), round(z)],
      rotation: [round(euler.x), round(euler.y), round(euler.z)],
      scale: [round(object.scale.x), round(object.scale.y), round(object.scale.z)],
    }
  }

  private setRay(event: MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(ndc, this.camera)
  }

  slotUnder(event: MouseEvent): { id: string | null; slot: string } | null {
    this.setRay(event)
    const targets = this.backdrop && !this.terrainHidden ? [this.propsRoot, this.backdrop] : [this.propsRoot]
    for (const hit of this.raycaster.intersectObjects(targets, true)) {
      if (!(hit.object instanceof THREE.Mesh)) continue
      let node: THREE.Object3D | null = hit.object
      while (node && node !== this.backdrop && node.userData.levelObjectId === undefined) node = node.parent
      if (!node || node.userData.light || this.hiddenIds.has(node.userData.levelObjectId as string)) continue
      return { id: node === this.backdrop ? null : (node.userData.levelObjectId as string), slot: slotOfHit(hit) }
    }
    return null
  }

  private pickObject(event: MouseEvent): string | null {
    this.setRay(event)
    for (const hit of this.raycaster.intersectObject(this.propsRoot, true)) {
      let node: THREE.Object3D | null = hit.object
      while (node && node.userData.levelObjectId === undefined) node = node.parent
      if (node && !this.hiddenIds.has(node.userData.levelObjectId as string)) return node.userData.levelObjectId as string
    }
    return null
  }

  beginPlacing(request: PlacementRequest): void {
    this.placement = request
    this.ghost.resetFeedback()
    this.ghost.showPlaceholder(DEFAULT_GHOST_COLOR, isShape(request.typeId) ? shapeGeometry(request.typeId).translate(0, -GHOST_LIFT, 0) : undefined)
    const { model } = findType(this.catalog, request.typeId)
    if (model) void this.ghost.upgradeToModel(model, DEFAULT_GHOST_COLOR, () => this.placement === request)
    this.ghost.root.visible = false
  }

  cancelPlacing(): void {
    const request = this.placement
    this.placement = null
    this.ghost.root.visible = false
    request?.cancel()
  }

  get placing(): boolean {
    return this.placement !== null
  }

  private groundHit(): THREE.Vector3 | null {
    const surfaces = [...this.placed.values()].flatMap(({ object }) => (object?.visible && !object.userData.light ? [object] : []))
    if (this.backdrop?.visible) surfaces.push(this.backdrop)
    const surface = this.raycaster.intersectObjects(surfaces, true)[0]
    if (surface) return surface.point
    if (this.backdrop?.visible) return null
    const hit = this.raycaster.ray.intersectPlane(this.floorPlane, new THREE.Vector3())
    return hit && hit.distanceTo(this.raycaster.ray.origin) <= this.camera.far ? hit : null
  }

  private groundBelow(x: number, fromY: number, z: number): number | null {
    this.raycaster.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0))
    const hit = this.groundHit()
    return hit ? Number(hit.y.toFixed(4)) : null
  }

  private surfacePoint(event: MouseEvent): Vec3 | null {
    this.setRay(event)
    const hit = this.groundHit()
    if (!hit) return null
    return [snapTo(hit.x, this.translationSnap), Number(hit.y.toFixed(4)), snapTo(hit.z, this.translationSnap)]
  }

  private insideBounds(point: Vec3): boolean {
    if (!this.bounds) return true
    const { min, max } = this.bounds
    return point[0] >= min[0] && point[0] <= max[0] && point[2] >= min[1] && point[2] <= max[1]
  }

  private readonly onPlacePointerDown = (event: PointerEvent): void => {
    if (!this.placement || event.button !== 0) return
    if (this.placeUnder(event)) event.stopImmediatePropagation()
  }

  placeUnder(event: MouseEvent): boolean {
    const point = this.surfacePoint(event)
    if (!this.placement || !point) return false
    if (!this.insideBounds(point)) {
      this.ghost.deny()
      return true
    }
    const { place: placeAt } = this.placement
    this.placement = null
    this.ghost.root.visible = false
    placeAt(point)
    return true
  }

  previewPlacing(event: MouseEvent): void {
    const point = this.surfacePoint(event)
    this.ghost.root.visible = point !== null
    if (!point) return
    this.ghostRest.set(point[0], point[1] + GHOST_LIFT, point[2])
    this.ghost.root.position.copy(this.ghostRest)
    this.ghost.setValid(this.insideBounds(point))
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.walking) return
    if (event.button === 0) this.pressAt = this.gizmo.dragging ? null : { x: event.clientX, y: event.clientY }
    if (event.button !== 2 || event.shiftKey) return
    this.focus = null
    this.flying = true
    this.updateOrbitEnabled()
    this.renderer.domElement.setPointerCapture(event.pointerId)
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.marquee) {
      this.updateMarquee(event)
      return
    }
    if (this.placement && !this.flying) {
      this.previewPlacing(event)
      return
    }
    if (!this.flying) return
    if ((event.buttons & 2) === 0) {
      this.stopFlying()
      return
    }
    const look = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ')
    look.y -= event.movementX * LOOK_SPEED
    look.x = THREE.MathUtils.clamp(look.x - event.movementY * LOOK_SPEED, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01)
    this.camera.quaternion.setFromEuler(look)
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.marquee) {
      if (event.button === 0) this.endMarquee(event)
      return
    }
    if (event.button === 0) this.endClick(event)
    if (event.button !== 2 || !this.flying) return
    this.stopFlying()
  }

  private endClick(event: PointerEvent): void {
    const press = this.pressAt
    this.pressAt = null
    if (!press) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_SLOP_PX) return
    this.onSelect(this.pickObject(event), event.shiftKey ? 'toggle' : event.altKey ? 'member' : 'replace')
  }

  private readonly onMarqueePointerDown = (event: PointerEvent): void => {
    if (this.walking || this.placement || event.button !== 0 || !(event.ctrlKey || event.metaKey)) return
    event.stopImmediatePropagation()
    const box = document.createElement('div')
    box.style.cssText = 'position:fixed;pointer-events:none;border:1px solid #ffc94d;background:rgba(255,201,77,0.12);z-index:50'
    document.body.appendChild(box)
    this.marquee = { x: event.clientX, y: event.clientY, box }
    this.updateMarquee(event)
    this.updateOrbitEnabled()
    this.renderer.domElement.setPointerCapture(event.pointerId)
  }

  private marqueeRect(event: PointerEvent): { left: number; top: number; right: number; bottom: number } {
    const { x, y } = this.marquee!
    return { left: Math.min(x, event.clientX), top: Math.min(y, event.clientY), right: Math.max(x, event.clientX), bottom: Math.max(y, event.clientY) }
  }

  private updateMarquee(event: PointerEvent): void {
    const { left, top, right, bottom } = this.marqueeRect(event)
    Object.assign(this.marquee!.box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` })
  }

  private endMarquee(event: PointerEvent | null): void {
    const marquee = this.marquee
    if (!marquee) return
    const rect = event && this.marqueeRect(event)
    marquee.box.remove()
    this.marquee = null
    this.updateOrbitEnabled()
    if (!event || !rect) return
    const { left, top, right, bottom } = rect
    const canvas = this.renderer.domElement.getBoundingClientRect()
    const center = new THREE.Vector3()
    const inside: string[] = []
    for (const [id, { object }] of this.placed) {
      if (!object?.visible) continue
      const box = boxOf(object)
      if (box.isEmpty()) continue
      box.getCenter(center).project(this.camera)
      const x = canvas.left + ((center.x + 1) / 2) * canvas.width
      const y = canvas.top + ((1 - center.y) / 2) * canvas.height
      if (center.z < 1 && x >= left && x <= right && y >= top && y <= bottom) inside.push(id)
    }
    this.onBoxSelect(inside, event.shiftKey)
  }

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.walking || this.flying || this.placement) return
    const id = this.pickObject(event)
    if (!id) return
    this.onSelect(id, event.altKey ? 'member' : 'replace')
    this.frame([id])
  }

  private frame(ids: readonly string[]): void {
    const bounds = new THREE.Box3()
    for (const id of ids) {
      this.placed.get(id)?.object?.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) bounds.expandByObject(child)
      })
    }
    if (bounds.isEmpty()) return
    const sphere = bounds.getBoundingSphere(new THREE.Sphere())
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2)
    const fitting = Math.min(halfFov, Math.atan(Math.tan(halfFov) * this.camera.aspect))
    const distance = Math.max(FOCUS_MIN_DISTANCE, (sphere.radius * FOCUS_MARGIN) / Math.sin(fitting))
    const forward = this.camera.getWorldDirection(new THREE.Vector3())
    this.camera.far = Math.max(this.camera.far, distance * 4)
    this.camera.updateProjectionMatrix()
    this.focus = {
      fromPosition: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPosition: sphere.center.clone().addScaledVector(forward, -distance),
      toTarget: sphere.center.clone(),
      elapsed: 0,
    }
  }

  private glide(dt: number): void {
    const focus = this.focus!
    focus.elapsed = Math.min(FOCUS_S, focus.elapsed + dt)
    const t = focus.elapsed / FOCUS_S
    const eased = 1 - (1 - t) ** 3
    this.camera.position.lerpVectors(focus.fromPosition, focus.toPosition, eased)
    this.controls.target.lerpVectors(focus.fromTarget, focus.toTarget, eased)
    this.camera.lookAt(this.controls.target)
    if (t === 1) this.focus = null
  }

  get isFlying(): boolean {
    return this.flying
  }

  get isWalking(): boolean {
    return this.walking
  }

  get isTransforming(): boolean {
    return this.gizmoDragging
  }

  private pointerLocked(): boolean {
    const el = this.renderer.domElement
    return (el.getRootNode() as Document | ShadowRoot).pointerLockElement === el
  }

  private aimedGround(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera)
    return this.groundHit()
  }

  async startWalk(): Promise<boolean> {
    if (this.walking) return false
    const start = this.aimedGround()
    if (!start) {
      this.onError('Aim the view at the ground of the map to start walking there.')
      return false
    }
    this.cancelPlacing()
    this.focus = null
    this.cameraBeforeWalk.position.copy(this.camera.position)
    this.cameraBeforeWalk.target.copy(this.controls.target)
    this.walking = true
    this.controls.enabled = false
    this.gizmo.detach()
    this.selectionBox.visible = false
    this.showLightPreviews([])
    this.camera.position.set(start.x, start.y + EYE_HEIGHT, start.z)
    this.camera.rotation.set(0, 0, 0, 'YXZ')
    try {
      await this.renderer.domElement.requestPointerLock()
    } catch (error) {
      this.onError(`Mouse look needs pointer lock (${error instanceof Error ? error.message : String(error)}). WASD (ZQSD on AZERTY) still walks, Escape leaves.`)
    }
    return true
  }

  private readonly onPointerLockError = (): void => {
    if (this.walking) this.onError('Mouse look needs pointer lock, which the browser refused. WASD (ZQSD on AZERTY) still walks, Escape leaves.')
  }

  stopWalk(): void {
    if (!this.walking) return
    this.walking = false
    this.flyKeys.clear()
    if (this.pointerLocked()) document.exitPointerLock()
    this.camera.position.copy(this.cameraBeforeWalk.position)
    this.controls.target.copy(this.cameraBeforeWalk.target)
    this.camera.lookAt(this.controls.target)
    this.updateOrbitEnabled()
    this.attachSelection()
    this.onWalkEnd()
  }

  private readonly onPointerLockChange = (): void => {
    if (this.walking && !this.pointerLocked()) this.stopWalk()
  }

  private readonly onWalkLook = (event: MouseEvent): void => {
    if (!this.walking) return
    const look = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ')
    look.y -= event.movementX * LOOK_SPEED
    look.x = THREE.MathUtils.clamp(look.x - event.movementY * LOOK_SPEED, -1.2, 1.2)
    look.z = 0
    this.camera.quaternion.setFromEuler(look)
  }

  private walk(dt: number): void {
    const move = new THREE.Vector3()
    for (const code of this.flyKeys) if (FLY_KEYS[code] && FLY_KEYS[code].y === 0) move.add(FLY_KEYS[code])
    if (move.lengthSq() > 0) {
      const yaw = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ').y
      move.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiplyScalar(WALK_SPEED * dt)
      this.camera.position.add(move)
    }
    const { min, max } = this.bounds ?? { min: [-Infinity, -Infinity], max: [Infinity, Infinity] }
    const x = THREE.MathUtils.clamp(this.camera.position.x, min[0]! + WALK_MARGIN, max[0]! - WALK_MARGIN)
    const z = THREE.MathUtils.clamp(this.camera.position.z, min[1]! + WALK_MARGIN, max[1]! - WALK_MARGIN)
    const ground = this.groundBelow(x, this.camera.position.y - EYE_HEIGHT + STEP_UP, z)
    this.camera.position.set(x, ground === null ? this.camera.position.y : ground + EYE_HEIGHT, z)
  }

  private readonly onLostPointerCapture = (): void => {
    if (this.flying) this.stopFlying()
    this.endMarquee(null)
  }

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault()
    if (event.button !== 2 || !event.shiftKey || event.ctrlKey || this.walking || this.flying) return
    this.cancelPlacing()
    const point = this.surfacePoint(event)
    this.onQuickAdd({ x: event.clientX, y: event.clientY }, point && this.insideBounds(point) ? point : null)
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey) return
    if (this.flying || this.walking) event.preventDefault()
    else if (isTypingTarget(event)) return
    if (event.code === 'Escape' && this.walking) this.stopWalk()
    if (event.code === 'Escape' && this.placement) this.cancelPlacing()
    if (event.code === 'KeyF' && this.selectedIds.length && !this.flying && !this.walking) this.frame(this.selectedIds)
    if (event.code in FLY_KEYS || event.code === 'ShiftLeft' || event.code === 'ShiftRight') this.flyKeys.add(event.code)
  }

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === 'Meta') this.flyKeys.clear()
    this.flyKeys.delete(event.code)
  }

  private readonly onBlur = (): void => {
    this.flyKeys.clear()
    if (this.flying) this.stopFlying()
  }

  private stopFlying(): void {
    this.flying = false
    const forward = this.camera.getWorldDirection(new THREE.Vector3())
    const onFloor = new THREE.Ray(this.camera.position, forward).intersectPlane(this.floorPlane, new THREE.Vector3())
    if (onFloor) this.controls.target.copy(onFloor)
    else this.controls.target.copy(this.camera.position).add(forward.setY(0).normalize().multiplyScalar(3))
    this.updateOrbitEnabled()
  }

  private fly(dt: number): void {
    const move = new THREE.Vector3()
    for (const code of this.flyKeys) if (FLY_KEYS[code]) move.add(FLY_KEYS[code])
    if (move.lengthSq() === 0) return
    const fast = this.flyKeys.has('ShiftLeft') || this.flyKeys.has('ShiftRight')
    const speed = FLY_SPEED * (fast ? FLY_FAST : 1) * dt
    this.camera.position.add(move.normalize().applyQuaternion(this.camera.quaternion).multiplyScalar(speed))
  }

  private onResize(): void {
    const width = Math.max(1, this.container.clientWidth)
    const height = Math.max(1, this.container.clientHeight)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
  }

  private readonly animate = (): void => {
    this.frameId = requestAnimationFrame(this.animate)
    const dt = Math.min(this.clock.getDelta(), 0.1)
    if (this.walking) this.walk(dt)
    else if (this.flying) this.fly(dt)
    else if (this.focus) this.glide(dt)
    else this.controls.update()
    if (this.ghost.root.visible) {
      this.ghost.tickFeedback(dt, this.ghostRest)
      this.ghost.applyShake()
      this.ghost.updateColors(dt)
    }
    if (this.gizmoDragging) this.updateSelectionBox()
    this.aimSunShadows()
    this.environment?.update(this.camera, dt)
    this.fog.near = this.camera.far * 0.4
    this.fog.far = this.camera.far
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    cancelAnimationFrame(this.frameId)
    this.resizeObserver.disconnect()
    this.mapToken++
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.onPlacePointerDown, { capture: true })
    el.removeEventListener('pointerdown', this.onMarqueePointerDown, { capture: true })
    el.removeEventListener('pointerdown', this.onPointerDown)
    el.removeEventListener('pointermove', this.onPointerMove)
    el.removeEventListener('pointerup', this.onPointerUp)
    el.removeEventListener('dblclick', this.onDoubleClick)
    el.removeEventListener('lostpointercapture', this.onLostPointerCapture)
    el.removeEventListener('contextmenu', this.onContextMenu)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    document.removeEventListener('pointerlockchange', this.onPointerLockChange)
    document.removeEventListener('pointerlockerror', this.onPointerLockError)
    document.removeEventListener('mousemove', this.onWalkLook)
    if (this.pointerLocked()) document.exitPointerLock()
    this.marquee?.box.remove()
    this.gizmo.removeEventListener('dragging-changed', this.onGizmoDragging)
    this.gizmo.removeEventListener('objectChange', this.onGizmoChange)
    this.gizmo.dispose()
    this.controls.dispose()
    for (const { object } of this.placed.values()) if (object) releaseObject(object)
    this.ghost.clear()
    if (this.backdrop) disposeTree(this.backdrop)
    this.grid?.dispose()
    disposeTree(this.floor)
    for (const model of this.models.values()) void model.then(disposeTree, () => {})
    this.materials.dispose()
    this.envMap.dispose()
    this.environment?.dispose()
    this.defaultBackground.dispose()
    this.defaultSun.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }
}
