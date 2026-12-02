import { defineNitroPlugin } from 'nitropack/runtime'

import { ensureJsquashInit } from '../utils/jsquash-init'

export default defineNitroPlugin(() => {
  ensureJsquashInit().catch((error: unknown) => {
    console.error('[jsquash] WASM init failed', error)
  })
})
