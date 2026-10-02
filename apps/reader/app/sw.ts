/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst, NetworkOnly } from 'workbox-strategies'

declare const self: ServiceWorkerGlobalScope

const STATIC_CACHE = 'skald-scan-static-v3'
const IMAGE_CACHE = 'skald-scan-pages-v2'

async function reloadOpenWindowClients() {
  const windows = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true
  })
  await Promise.all(windows.map((client) => {
    if (!('navigate' in client)) return undefined
    const windowClient = client as WindowClient
    return windowClient.navigate(windowClient.url)
  }))
}

self.skipWaiting()
clientsClaim()

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})

self.addEventListener('activate', (event) => {
  event.waitUntil(reloadOpenWindowClients())
})

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

registerRoute(
  ({ url, sameOrigin }) => sameOrigin && /\/api\/pages\/[^/]+\/[^/]+\/\d+$/.test(url.pathname),
  async ({ request }) => {
    const cache = await caches.open(IMAGE_CACHE)
    const cached = await cache.match(request)
    if (cached) return cached
    return fetch(request)
  }
)

registerRoute(
  ({ url, sameOrigin }) =>
    sameOrigin
    && /\.(?:js|css|woff2?|ttf|png|jpg|jpeg|gif|svg|webp|ico)$/.test(url.pathname)
    && !url.pathname.endsWith('/sw.js'),
  new CacheFirst({ cacheName: STATIC_CACHE })
)

const navigationHandler = createHandlerBoundToURL('/')
registerRoute(new NavigationRoute(navigationHandler, {
  denylist: [/^\/api\//]
}))

registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/'),
  new NetworkOnly()
)
