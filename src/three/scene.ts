import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { clone as cloneModel } from 'three/addons/utils/SkeletonUtils.js'
import type { Catalog, Level, Transform, Vec3 } from '../core/types.js'
import { findType } from '../core/level.js'
import { boundsOf, loadMapObject, type Bounds, type EditorMap } from './map.js'

export type GizmoMode = 'select' | 'translate' | 'rotate' | 'scale'
export type SelectHow = 'replace' | 'toggle' | 'add' | 'member'

export interface SceneCallbacks {
  place(typeId: string, position: Vec3): void
  select(ids: string[], how: SelectHow): void
  transform(transforms: Record<string, Transform>): void
  placingEnded(): void
  error(message: string): void
}

interface Placed {
  root: THREE.Group
  type: string
}

const CLICK_SLOP = 4
const MIN_SCALE = 0.001
const FLY_SPEED = 8
const LOOK_SPEED = 0.004
const GHOST_OK = new THREE.MeshBasicMaterial({ color: '#3ddc84', transparent: true, opacity: 0.5, depthWrite: false })
const GHOST_BAD = new THREE.MeshBasicMaterial({ color: '#ff4d4d', transparent: true, opacity: 0.5, depthWrite: false })

function round(n: number): number {
  return Math.round(n * 10000) / 10000
}

export class EditorScene {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true })
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 5000)
  private readonly orbit: OrbitControls
  private readonly gizmo: TransformControls
  private readonly pivot = new THREE.Object3D()
  private readonly raycaster = new THREE.Raycaster()
  private readonly loader = new GLTFLoader()
  private readonly models = new Map<string, Promise<THREE.Object3D>>()
  private readonly placed = new Map<string, Placed>()
  private readonly boxes = new Map<string, THREE.BoxHelper>()
  private readonly keys = new Set<string>()
  private readonly marquee = document.createElement('div')
  private readonly resizeObserver: ResizeObserver
  private readonly clock = new THREE.Clock()
  private mapObject: THREE.Object3D | null = null
  private grid: THREE.GridHelper | null = null
  private bounds: Bounds | null = null
  private selected: string[] = []
  private hidden = new Set<string>()
  private mode: GizmoMode = 'translate'
  private ghost: { typeId: string; object: THREE.Object3D; point: Vec3 | null } | null = null
  private down: { x: number; y: number; button: number; marquee: boolean; shift: boolean } | null = null
  private dragStart: { pivot: THREE.Matrix4; roots: Map<string, THREE.Matrix4> } | null = null
  private flying = false
  private frame = 0

  constructor(private readonly container: HTMLElement, private readonly catalog: Catalog, private readonly callbacks: SceneCallbacks) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    container.append(this.renderer.domElement)
    this.renderer.domElement.style.display = 'block'
    this.marquee.style.cssText = 'position:absolute;border:1px solid #4da3ff;background:#4da3ff22;pointer-events:none;display:none'
    container.append(this.marquee)

    this.scene.background = new THREE.Color('#1d1f24')
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#445', 1.2))
    const sun = new THREE.DirectionalLight('#ffffff', 2)
    sun.position.set(30, 60, 20)
    this.scene.add(sun, this.pivot)

    this.camera.position.set(20, 20, 20)
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement)
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null }
    this.orbit.enableDamping = false

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement)
    this.scene.add(this.gizmo.getHelper())
    this.gizmo.addEventListener('dragging-changed', (e) => this.onDragging(Boolean(e.value)))
    this.gizmo.addEventListener('objectChange', () => this.onGizmoChange())

    const dom = this.renderer.domElement
    dom.addEventListener('pointerdown', this.onMarqueeDown, { capture: true })
    dom.addEventListener('pointerdown', this.onPointerDown)
    dom.addEventListener('pointermove', this.onPointerMove)
    dom.addEventListener('pointerup', this.onPointerUp)
    dom.addEventListener('dblclick', this.onDoubleClick)
    dom.addEventListener('contextmenu', (e) => e.preventDefault())
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.stopFlying)
    dom.addEventListener('lostpointercapture', this.stopFlying)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.renderer.setAnimationLoop(() => this.tick())
  }

  get isBusy(): boolean {
    return this.flying || this.gizmo.dragging
  }

  async setMap(map: EditorMap): Promise<void> {
    const object = await loadMapObject(map.source)
    if (this.mapObject) disposeObject(this.mapObject, this.scene)
    if (this.grid) disposeObject(this.grid, this.scene)
    this.mapObject = object
    this.scene.add(object)
    this.bounds = map.bounds ?? boundsOf(object)
    const width = this.bounds.max[0] - this.bounds.min[0]
    const depth = this.bounds.max[1] - this.bounds.min[1]
    const cell = map.gridSize ?? 1
    const size = Math.max(width, depth)
    this.grid = new THREE.GridHelper(size, Math.max(1, Math.round(size / cell)), '#666', '#3a3a3a')
    this.grid.position.set((this.bounds.min[0] + this.bounds.max[0]) / 2, 0.01, (this.bounds.min[1] + this.bounds.max[1]) / 2)
    this.scene.add(this.grid)
    const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere())
    const radius = Math.max(sphere.radius, size / 2, 1)
    this.orbit.target.copy(sphere.center)
    this.camera.position.copy(sphere.center).add(new THREE.Vector3(radius, radius * 0.9, radius))
    this.camera.lookAt(this.orbit.target)
  }

  sync(level: Level): void {
    const ids = new Set(level.objects.map((o) => o.id))
    for (const [id, entry] of this.placed) {
      if (!ids.has(id)) {
        this.scene.remove(entry.root)
        this.placed.delete(id)
      }
    }
    for (const object of level.objects) {
      let entry = this.placed.get(object.id)
      if (entry && entry.type !== object.type) {
        this.scene.remove(entry.root)
        entry = undefined
      }
      if (!entry) {
        entry = { root: new THREE.Group(), type: object.type }
        entry.root.userData.levelId = object.id
        this.placed.set(object.id, entry)
        this.scene.add(entry.root)
        this.fillWithModel(entry.root, object.type)
      }
      if (!this.dragStart) {
        entry.root.position.fromArray(object.position)
        entry.root.rotation.fromArray(object.rotation)
        entry.root.scale.fromArray(object.scale)
      }
      entry.root.visible = !this.hidden.has(object.id)
    }
    this.select(this.selected.filter((id) => ids.has(id)))
  }

  select(ids: readonly string[]): void {
    this.selected = [...ids]
    for (const [id, box] of this.boxes) {
      if (!this.selected.includes(id)) {
        disposeObject(box, this.scene)
        this.boxes.delete(id)
      }
    }
    for (const id of this.selected) {
      const entry = this.placed.get(id)
      if (entry && !this.boxes.has(id)) {
        const box = new THREE.BoxHelper(entry.root, '#ffb020')
        this.boxes.set(id, box)
        this.scene.add(box)
      }
    }
    this.attachGizmo()
  }

  setHidden(ids: readonly string[]): void {
    this.hidden = new Set(ids)
    for (const [id, entry] of this.placed) entry.root.visible = !this.hidden.has(id)
    this.attachGizmo()
  }

  setGizmoMode(mode: GizmoMode): void {
    this.mode = mode
    if (mode !== 'select') this.gizmo.setMode(mode)
    this.attachGizmo()
  }

  setSnaps(translation: number, rotationDegrees: number, scale: number): void {
    this.gizmo.setTranslationSnap(translation || null)
    this.gizmo.setRotationSnap(rotationDegrees ? THREE.MathUtils.degToRad(rotationDegrees) : null)
    this.gizmo.setScaleSnap(scale || null)
  }

  beginPlacing(typeId: string): void {
    this.cancelPlacing(false)
    const object = new THREE.Group()
    this.ghost = { typeId, object, point: null }
    object.visible = false
    this.scene.add(object)
    this.fillWithModel(object, typeId, true)
  }

  cancelPlacing(notify = true): void {
    if (!this.ghost) return
    this.scene.remove(this.ghost.object)
    this.ghost = null
    if (notify) this.callbacks.placingEnded()
  }

  focus(ids: readonly string[]): void {
    const box = new THREE.Box3()
    const roots = ids.length ? ids.map((id) => this.placed.get(id)?.root).filter((r) => r !== undefined) : [...this.placed.values()].map((e) => e.root)
    for (const root of roots) box.expandByObject(root)
    if (box.isEmpty()) return
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    const direction = this.camera.position.clone().sub(this.orbit.target).normalize()
    this.orbit.target.copy(sphere.center)
    this.camera.position.copy(sphere.center).addScaledVector(direction, Math.max(sphere.radius * 2.5, 2))
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null)
    this.resizeObserver.disconnect()
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.stopFlying)
    this.gizmo.dispose()
    this.orbit.dispose()
    this.scene.traverse((child) => disposeObject(child))
    for (const model of this.models.values()) void model.then((m) => disposeObject(m), () => undefined)
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
    this.marquee.remove()
  }

  private model(url: string): Promise<THREE.Object3D> {
    let model = this.models.get(url)
    if (!model) {
      model = this.loader.loadAsync(url).then((gltf) => gltf.scene)
      this.models.set(url, model)
    }
    return model
  }

  private fillWithModel(target: THREE.Group, typeId: string, ghost = false): void {
    const url = findType(this.catalog, typeId).model
    this.model(url).then(
      (model) => {
        const copy = cloneModel(model)
        if (ghost) copy.traverse((child) => {
          if (child instanceof THREE.Mesh) child.material = GHOST_OK
        })
        target.add(copy)
      },
      (error: unknown) => {
        target.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ff00ff', wireframe: true })))
        this.callbacks.error(`Could not load model ${url} for "${typeId}": ${error instanceof Error ? error.message : String(error)}`)
      },
    )
  }

  private visibleRoots(): THREE.Group[] {
    return [...this.placed.values()].filter((e) => e.root.visible).map((e) => e.root)
  }

  private attachGizmo(): void {
    const roots = this.selected.map((id) => this.placed.get(id)?.root).filter((r): r is THREE.Group => r !== undefined && r.visible)
    if (this.mode === 'select' || roots.length === 0) {
      this.gizmo.detach()
      return
    }
    const first = roots[0]!
    this.pivot.position.copy(first.position)
    if (roots.length === 1) {
      this.pivot.quaternion.copy(first.quaternion)
      this.pivot.scale.copy(first.scale)
    } else {
      this.pivot.quaternion.identity()
      this.pivot.scale.set(1, 1, 1)
    }
    this.pivot.updateMatrixWorld()
    this.gizmo.attach(this.pivot)
  }

  private onDragging(dragging: boolean): void {
    this.orbit.enabled = !dragging
    if (dragging) {
      this.pivot.updateMatrixWorld()
      const roots = new Map<string, THREE.Matrix4>()
      for (const id of this.selected) {
        const root = this.placed.get(id)?.root
        if (root?.visible) roots.set(id, root.matrix.clone())
      }
      this.dragStart = { pivot: this.pivot.matrixWorld.clone().invert(), roots }
      return
    }
    const start = this.dragStart
    this.dragStart = null
    if (!start) return
    const transforms: Record<string, Transform> = {}
    for (const [id, matrix] of start.roots) {
      const root = this.placed.get(id)?.root
      if (!root || root.matrix.equals(matrix)) continue
      transforms[id] = {
        position: root.position.toArray().map(round) as Vec3,
        rotation: [round(root.rotation.x), round(root.rotation.y), round(root.rotation.z)],
        scale: root.scale.toArray().map(round) as Vec3,
      }
    }
    if (Object.keys(transforms).length) this.callbacks.transform(transforms)
  }

  private onGizmoChange(): void {
    if (!this.dragStart) return
    this.pivot.updateMatrixWorld()
    const delta = this.pivot.matrixWorld.clone().multiply(this.dragStart.pivot)
    for (const [id, start] of this.dragStart.roots) {
      const root = this.placed.get(id)?.root
      if (!root) continue
      root.matrix.copy(delta).multiply(start)
      root.matrix.decompose(root.position, root.quaternion, root.scale)
      this.clampToBounds(root.position)
      for (const axis of ['x', 'y', 'z'] as const) {
        if (Math.abs(root.scale[axis]) < MIN_SCALE) root.scale[axis] = Math.sign(root.scale[axis]) * MIN_SCALE || MIN_SCALE
      }
      root.updateMatrix()
    }
  }

  private clampToBounds(position: THREE.Vector3): void {
    if (!this.bounds) return
    position.x = THREE.MathUtils.clamp(position.x, this.bounds.min[0], this.bounds.max[0])
    position.z = THREE.MathUtils.clamp(position.z, this.bounds.min[1], this.bounds.max[1])
  }

  private inBounds(point: Vec3): boolean {
    if (!this.bounds) return false
    return point[0] >= this.bounds.min[0] && point[0] <= this.bounds.max[0] && point[2] >= this.bounds.min[1] && point[2] <= this.bounds.max[1]
  }

  private setPointer(event: MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.raycaster.setFromCamera(new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), this.camera)
  }

  private surfacePoint(event: MouseEvent): Vec3 | null {
    this.setPointer(event)
    const targets = [...this.visibleRoots(), ...(this.mapObject ? [this.mapObject] : [])]
    const hit = this.raycaster.intersectObjects(targets, true)[0]
    return hit ? [round(hit.point.x), round(hit.point.y), round(hit.point.z)] : null
  }

  private pick(event: MouseEvent): string | null {
    this.setPointer(event)
    let object: THREE.Object3D | null = this.raycaster.intersectObjects(this.visibleRoots(), true)[0]?.object ?? null
    while (object && object.userData.levelId === undefined) object = object.parent
    return (object?.userData.levelId as string | undefined) ?? null
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button === 2) {
      this.flying = true
      this.orbit.enabled = false
      this.renderer.domElement.setPointerCapture(event.pointerId)
      return
    }
    if (event.button !== 0 || this.gizmo.dragging || this.isMarquee(event)) return
    this.down = { x: event.clientX, y: event.clientY, button: event.button, marquee: false, shift: event.shiftKey }
  }

  private isMarquee(event: PointerEvent): boolean {
    return event.button === 0 && (event.metaKey || event.ctrlKey) && !this.ghost
  }

  private readonly onMarqueeDown = (event: PointerEvent): void => {
    if (!this.isMarquee(event)) return
    this.down = { x: event.clientX, y: event.clientY, button: event.button, marquee: true, shift: event.shiftKey }
    this.orbit.enabled = false
    this.renderer.domElement.setPointerCapture(event.pointerId)
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.flying) {
      const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ')
      euler.y -= event.movementX * LOOK_SPEED
      euler.x = THREE.MathUtils.clamp(euler.x - event.movementY * LOOK_SPEED, -1.5, 1.5)
      this.camera.quaternion.setFromEuler(euler)
      return
    }
    if (this.down?.marquee) {
      const rect = this.container.getBoundingClientRect()
      const left = Math.min(this.down.x, event.clientX) - rect.left
      const top = Math.min(this.down.y, event.clientY) - rect.top
      Object.assign(this.marquee.style, {
        display: 'block',
        left: `${left}px`,
        top: `${top}px`,
        width: `${Math.abs(event.clientX - this.down.x)}px`,
        height: `${Math.abs(event.clientY - this.down.y)}px`,
      })
      return
    }
    if (!this.ghost) return
    const point = this.surfacePoint(event)
    this.ghost.point = point
    this.ghost.object.visible = point !== null
    if (!point) return
    this.ghost.object.position.fromArray(point)
    const material = this.inBounds(point) ? GHOST_OK : GHOST_BAD
    this.ghost.object.traverse((child) => {
      if (child instanceof THREE.Mesh) child.material = material
    })
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (event.button === 2 && this.flying) return this.stopFlying()
    const down = this.down
    this.down = null
    if (!down || event.button !== 0) return
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y) > CLICK_SLOP
    if (down.marquee) {
      this.orbit.enabled = true
      this.marquee.style.display = 'none'
      if (moved) this.callbacks.select(this.idsInRect(down.x, down.y, event.clientX, event.clientY), down.shift ? 'add' : 'replace')
      return
    }
    if (moved) return
    if (this.ghost) {
      const point = this.surfacePoint(event)
      if (point && this.inBounds(point)) {
        const typeId = this.ghost.typeId
        this.cancelPlacing()
        this.callbacks.place(typeId, point)
      }
      return
    }
    const id = this.pick(event)
    const how: SelectHow = event.altKey ? 'member' : event.shiftKey ? 'toggle' : 'replace'
    this.callbacks.select(id ? [id] : [], how)
  }

  private readonly stopFlying = (): void => {
    if (!this.flying) return
    this.flying = false
    this.keys.clear()
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion)
    this.orbit.target.copy(this.camera.position).addScaledVector(forward, this.camera.position.distanceTo(this.orbit.target))
    this.orbit.enabled = true
  }

  private readonly onDoubleClick = (event: MouseEvent): void => {
    const id = this.pick(event)
    if (id) this.focus([id])
  }

  private idsInRect(x1: number, y1: number, x2: number, y2: number): string[] {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const [left, right, top, bottom] = [Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2)]
    const ids: string[] = []
    for (const [id, entry] of this.placed) {
      if (!entry.root.visible) continue
      const box = new THREE.Box3().setFromObject(entry.root)
      if (box.isEmpty()) continue
      const p = box.getCenter(new THREE.Vector3()).project(this.camera)
      if (p.z > 1) continue
      const x = rect.left + ((p.x + 1) / 2) * rect.width
      const y = rect.top + ((1 - p.y) / 2) * rect.height
      if (x >= left && x <= right && y >= top && y <= bottom) ids.push(id)
    }
    return ids
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.flying) this.keys.add(event.code)
    else if (event.code === 'Escape') this.cancelPlacing()
  }

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code)
  }

  private fly(dt: number): void {
    const move = new THREE.Vector3(
      Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA')),
      Number(this.keys.has('KeyE')) - Number(this.keys.has('KeyQ')),
      Number(this.keys.has('KeyS')) - Number(this.keys.has('KeyW')),
    )
    if (move.lengthSq() === 0) return
    const speed = FLY_SPEED * (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 4 : 1)
    this.camera.position.addScaledVector(move.normalize().applyQuaternion(this.camera.quaternion), speed * dt)
  }

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth)
    const height = Math.max(1, this.container.clientHeight)
    this.renderer.setSize(width, height)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private tick(): void {
    const dt = Math.min(this.clock.getDelta(), 0.1)
    if (this.flying) this.fly(dt)
    else this.orbit.update()
    if (++this.frame % 2 === 0) for (const box of this.boxes.values()) box.update()
    this.renderer.render(this.scene, this.camera)
  }
}

function disposeObject(object: THREE.Object3D, parent?: THREE.Object3D): void {
  parent?.remove(object)
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    mesh.geometry?.dispose()
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const material of materials) {
      if (material === GHOST_OK || material === GHOST_BAD) continue
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose()
      material.dispose()
    }
  })
}
