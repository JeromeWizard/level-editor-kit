import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { sunDirection } from '../core/environment.js'
import type { LevelEnvironment } from '../core/types.js'

export interface EnvironmentView {
  readonly sun: THREE.DirectionalLight
  apply(settings: LevelEnvironment): void
  update(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, seconds: number): void
  dispose(): void
}

const SKY_SIZE = 10000
const DAY_SKY_BRIGHTNESS = 0.28
const NIGHT_SKY_BRIGHTNESS = 1
const NIGHT_SKY = new THREE.Color(0.008, 0.015, 0.04)
const SUN_DISTANCE = 100
const CLEAR_VIEW = 1000
const FOGGY_VIEW = 30
const SUN_INTENSITY = 3
const MOON_INTENSITY = 0.7
const LOW_SUN = new THREE.Color('#ff8a45')
const HIGH_SUN = new THREE.Color('#fff1dc')
const MOON = new THREE.Color('#9db8ff')
const DAY_FOG = new THREE.Color('#c3d8e8')
const DUSK_FOG = new THREE.Color('#d9a583')
const NIGHT_FOG = new THREE.Color('#10151f')
const CLOUD_FOG = new THREE.Color('#aab2b8')

export function createEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, settings: LevelEnvironment): EnvironmentView {
  const sky = new Sky()
  sky.scale.setScalar(SKY_SIZE)
  sky.raycast = () => {}
  const uniforms = sky.material.uniforms as Record<string, THREE.IUniform>
  const toneMapping = '#include <tonemapping_fragment>'
  if (!sky.material.fragmentShader.includes(toneMapping)) throw new Error('This version of three.js has a sky shader the environment cannot dim')
  sky.material.fragmentShader = sky.material.fragmentShader.replace(toneMapping, `gl_FragColor.rgb = gl_FragColor.rgb * skyBrightness + nightSky;\n${toneMapping}`).replace(/^/, 'uniform float skyBrightness;\nuniform vec3 nightSky;\n')
  sky.material.uniforms.skyBrightness = { value: DAY_SKY_BRIGHTNESS }
  sky.material.uniforms.nightSky = { value: new THREE.Color() }
  const sun = new THREE.DirectionalLight()
  const nightGlow = new THREE.HemisphereLight(0x8fa8dd, 0x2a3040)
  const fog = new THREE.Fog(DAY_FOG)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const captureScene = new THREE.Scene()
  let capture: THREE.WebGLRenderTarget | null = null
  let captureIsStale = true
  let fogAmount = 0

  scene.add(sky, sun, sun.target, nightGlow)
  scene.fog = fog

  function apply({ time, direction, sun: strength, clouds, fog: amount, ambient }: LevelEnvironment): void {
    const toSun = new THREE.Vector3(...sunDirection({ time, direction }))
    const height = toSun.y
    const daylight = THREE.MathUtils.smoothstep(height, -0.12, 0.2)
    const overcast = THREE.MathUtils.smoothstep(clouds, 0.5, 1)
    const isDay = height >= 0
    uniforms.sunPosition!.value.copy(toSun)
    uniforms.skyBrightness!.value = THREE.MathUtils.lerp(NIGHT_SKY_BRIGHTNESS, DAY_SKY_BRIGHTNESS, daylight)
    uniforms.nightSky!.value.copy(NIGHT_SKY).multiplyScalar(1 - daylight)
    uniforms.cloudCoverage!.value = clouds
    uniforms.cloudDensity!.value = 0.4 + 0.4 * overcast
    sun.position.copy(toSun).multiplyScalar(isDay ? SUN_DISTANCE : -SUN_DISTANCE)
    if (isDay) sun.color.lerpColors(LOW_SUN, HIGH_SUN, THREE.MathUtils.smoothstep(height, 0, 0.5))
    else sun.color.copy(MOON)
    sun.intensity = strength * (isDay ? SUN_INTENSITY : MOON_INTENSITY) * THREE.MathUtils.smoothstep(Math.abs(height), 0, 0.15) * (1 - 0.85 * overcast)
    nightGlow.intensity = ambient * 0.4 * (1 - daylight)
    scene.environmentIntensity = ambient * THREE.MathUtils.lerp(1.2, 0.55, THREE.MathUtils.smoothstep(height, 0.1, 0.6))
    const dusk = 1 - THREE.MathUtils.smoothstep(Math.abs(height), 0, 0.35)
    fog.color.lerpColors(NIGHT_FOG, DAY_FOG, daylight).lerp(DUSK_FOG, dusk * daylight).lerp(CLOUD_FOG, overcast * daylight)
    fogAmount = amount
    captureIsStale = true
  }

  function captureSky(): void {
    captureIsStale = false
    uniforms.showSunDisc!.value = 0
    captureScene.add(sky)
    const next = pmrem.fromScene(captureScene)
    scene.add(sky)
    uniforms.showSunDisc!.value = 1
    scene.environment = next.texture
    capture?.dispose()
    capture = next
  }

  apply(settings)

  return {
    sun,
    apply,
    update(camera, seconds) {
      uniforms.time!.value += seconds
      sky.position.setFromMatrixPosition(camera.matrixWorld)
      fog.far = Math.min(camera.far, CLEAR_VIEW * (FOGGY_VIEW / CLEAR_VIEW) ** fogAmount)
      fog.near = fog.far * 0.4 * (1 - fogAmount)
      if (captureIsStale) captureSky()
    },
    dispose() {
      scene.remove(sky, sun, sun.target, nightGlow)
      scene.fog = null
      scene.environment = null
      scene.environmentIntensity = 1
      sky.dispose()
      sun.dispose()
      nightGlow.dispose()
      capture?.dispose()
      pmrem.dispose()
    },
  }
}
