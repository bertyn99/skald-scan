import { ALL_CANONICAL_CATEGORIES } from '@skald-scan/shared'
import { defineEventHandler, setResponseHeader } from 'h3'

const CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)
  return {
    categories: ALL_CANONICAL_CATEGORIES.map(c => ({
      slug: c.slug,
      facet: c.facet,
      label: c.label
    }))
  }
})
