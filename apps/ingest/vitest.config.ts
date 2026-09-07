import { defineConfig } from 'vitest/config'

import { wasmAsModulePlugin } from '../../packages/ingest/build/jsquash-wasm.ts'

export default defineConfig({
  plugins: [wasmAsModulePlugin()],
  test: {
    environment: 'node'
  }
})
