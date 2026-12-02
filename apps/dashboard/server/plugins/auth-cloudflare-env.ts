import { defineNitroPlugin } from 'nitropack/runtime'

import { captureAuthCloudflareEnv, getCloudflareAuthEnv } from '../utils/auth'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    captureAuthCloudflareEnv(getCloudflareAuthEnv(event))
  })
})
