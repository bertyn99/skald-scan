import { defineProvider } from '@nuxt/image/runtime'
import { applyMediaModifiers } from '@skald-scan/shared'

/**
 * Rewrites Nuxt Image modifiers onto the dashboard media CDN
 * (`?w=` / `?q=` allowlist). No IPX/Sharp — transforms stay on dashboard.
 */
export default defineProvider({
  getImage(src, { modifiers }) {
    return {
      url: applyMediaModifiers(src, {
        width: modifiers.width,
        quality: modifiers.quality,
        format: modifiers.format,
        fit: modifiers.fit
      })
    }
  }
})
