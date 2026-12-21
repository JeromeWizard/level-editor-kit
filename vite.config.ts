import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ command }) => ({
  plugins: [vue()],
  define: command === 'build' ? { 'process.env.NODE_ENV': JSON.stringify('production') } : {},
  build: {
    lib: { entry: { index: 'src/index.ts', core: 'src/core/index.ts' }, formats: ['es'] },
    rollupOptions: { external: [/^three/] },
  },
}))
