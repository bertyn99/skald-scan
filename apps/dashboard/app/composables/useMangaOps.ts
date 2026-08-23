import { createMangaOps } from '~/utils/manga-ops'

export function useMangaOps() {
  return createMangaOps({
    request: (path, opts) => $fetch(path, {
      method: opts?.method,
      body: opts?.body as Record<string, unknown> | undefined,
      query: opts?.query,
      timeout: opts?.timeout,
      headers: opts?.headers
    })
  })
}

