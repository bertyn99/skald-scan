/**
 * Skald Scan Service Worker
 *
 * Caching strategies:
 *  - Static assets (JS/CSS/fonts/images from same origin): cache-first.
 *  - Page images (/api/proxy/.../pages/N): stale-while-revalidate.
 *  - Everything else: network-only (no caching).
 *
 * Only same-origin GET requests are intercepted.
 * Old caches are purged on activate.
 */

const STATIC_CACHE = 'skald-scan-static-v2'
const IMAGE_CACHE = 'skald-scan-pages-v2'
const MAX_IMAGE_CACHE_SIZE = 500 * 1024 * 1024 // 500 MB

// --- Install: pre-cache critical static assets ---
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      cache.addAll([
        '/',
        '/offline'
      ]).catch(() => {
        // If pre-cache fails (e.g. /offline doesn't exist), continue install
      })
    )
  )
  self.skipWaiting()
})

// --- Activate: clean up old caches ---
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== STATIC_CACHE && name !== IMAGE_CACHE)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  )
})

// --- Fetch: route to appropriate caching strategy ---
self.addEventListener('fetch', (event) => {
  const { request } = event

  // Only handle same-origin GET requests
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Page images → stale-while-revalidate
  if (isPageImageRequest(url.pathname)) {
    event.respondWith(staleWhileRevalidate(event.request))
    return
  }

  // Static assets → cache-first
  if (isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(event.request))
    return
  }

  // Everything else: default browser behaviour (network)
})

// --- Helpers ---

function isPageImageRequest(pathname) {
  return /\/api\/proxy\/manga\/[^/]+\/chapters\/[^/]+\/pages\/\d+$/.test(pathname)
}

function isStaticAsset(pathname) {
  return /\.(?:js|css|woff2?|ttf|png|jpg|jpeg|gif|svg|webp|ico)$/.test(pathname)
}

/**
 * Cache-first: serve from cache immediately, fall back to network.
 * Used for static assets that rarely change.
 */
async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached

  const response = await fetch(request)
  if (response.ok) {
    cache.put(request, response.clone())
  }
  return response
}

/**
 * Stale-while-revalidate: serve cached immediately if available,
 * then fetch a fresh copy in the background to update the cache.
 * Used for page images — gives instant offline reads.
 */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(IMAGE_CACHE)
  const cached = await cache.match(request)

  // Background fetch to update cache (non-blocking)
  const networkFetch = fetch(request)
    .then((response) => {
      if (response.ok) {
        cache.put(request, response.clone())
        evictIfNeeded(cache)
      }
      return response
    })
    .catch(() => {
      // Network failed — if we have cache, the cached response is already returned
    })

  // Serve from cache immediately if available; otherwise wait for network
  if (cached) return cached
  return networkFetch
}

/**
 * LRU eviction: when cache exceeds entry threshold, remove oldest entries.
 * Uses request insertion order as a proxy for recency.
 */
async function evictIfNeeded(cache) {
  const entries = await cache.keys()
  if (entries.length < 200) return

  // Delete oldest third (simple LRU approximation)
  const toDelete = entries.slice(0, Math.floor(entries.length / 3))
  await Promise.all(toDelete.map((req) => cache.delete(req)))
}
