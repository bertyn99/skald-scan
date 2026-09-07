import { defineConfig } from 'vitest/config'

import { wasmAsModulePlugin } from './build/jsquash-wasm.ts'

export default defineConfig({
  plugins: [wasmAsModulePlugin()],
  test: {
    environment: 'node'
  }
})
