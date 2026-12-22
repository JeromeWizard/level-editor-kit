import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import decoderWasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url'
import decoderScript from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url'

const decoderFiles = new THREE.LoadingManager().setURLModifier((url) => (url.endsWith('.wasm') ? decoderWasm : decoderScript))
const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader(decoderFiles).setDecoderPath('draco/'))

export function loadGltf(url: string): Promise<GLTF> {
  return loader.loadAsync(url)
}
