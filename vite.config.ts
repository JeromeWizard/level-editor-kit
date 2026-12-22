import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import levelEditor from './vite/index.js'

export default defineConfig(({ command }) => ({
  plugins: [vue(), levelEditor()],
  define: command === 'build' ? { 'process.env.NODE_ENV': JSON.stringify('production') } : {},
  build: {
    lib: { entry: { index: 'src/index.ts', core: 'src/core/index.ts', environment: 'src/three/environment.ts', materials: 'src/three/materials.ts' }, formats: ['es'] },
    rollupOptions: { external: (id) => id.startsWith('three') && !id.includes('/draco/') },
  },
}))
