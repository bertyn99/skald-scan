# Two apps stay; peel media off the dashboard later

Reader (`apps/reader`) and dashboard (`apps/dashboard`) remain separate Nuxt apps on separate Workers. Do not merge them. Later extracts (media CDN, then ingest) come **out of the dashboard Worker**, not by collapsing the reader into it.

**Why:** deploy isolation, admin vs guest surface, and PWA/offline on the reader origin. Cookie and CORS issues are solved with a shared parent domain (or a reader-origin session cookie) and Access on the dashboard hostname — not by one Nuxt app.

**Later shape:** Reader stays UI + BFF + `/api/pages` hop. Dashboard keeps catalog, auth, admin, D1, queues, enqueue wanted. A **media Worker** serves page/cover bytes from R2. Ingest (Container/sidecar) is a further extract so scrape/encode is not on the API isolate.

**Considered:** one Nuxt with route groups — rejected; it does not fix ingest or page-byte QPS and throws away the Worker seam we want to deepen. Putting R2 on the reader Worker — rejected; the reader stays binding-free.
