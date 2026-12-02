/**
 * Reader BFF allowlist: only Catalog, Member, and Auth dashboard paths
 * may pass through `/api/proxy`. Pages stay on `/api/pages` (separate route).
 */

const READ = new Set(['GET', 'HEAD'])
const ALL = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])

type BffRule = {
  methods: ReadonlySet<string>
  pattern: RegExp
}

const RULES: readonly BffRule[] = [
  { methods: ALL, pattern: /^\/api\/auth(?:\/|$)/ },
  { methods: READ, pattern: /^\/api\/health$/ },
  { methods: READ, pattern: /^\/api\/discover$/ },
  { methods: READ, pattern: /^\/api\/home$/ },
  { methods: READ, pattern: /^\/api\/cover\/external$/ },
  { methods: READ, pattern: /^\/api\/manga$/ },
  { methods: READ, pattern: /^\/api\/manga\/genres$/ },
  { methods: READ, pattern: /^\/api\/manga\/categories$/ },
  { methods: READ, pattern: /^\/api\/manga\/[^/]+$/ },
  { methods: READ, pattern: /^\/api\/manga\/[^/]+\/cover$/ },
  { methods: READ, pattern: /^\/api\/manga\/[^/]+\/chapters$/ },
  { methods: READ, pattern: /^\/api\/manga\/[^/]+\/chapters\/[^/]+$/ },
  { methods: READ, pattern: /^\/api\/manga\/[^/]+\/chapters\/[^/]+\/pages$/ },
  { methods: READ, pattern: /^\/api\/manga\/[^/]+\/chapters\/[^/]+\/pages\/[^/]+$/ },
  { methods: READ, pattern: /^\/api\/manga\/[^/]+\/chapters\/[^/]+\/download$/ },
  { methods: new Set(['GET', 'HEAD', 'POST', 'DELETE']), pattern: /^\/api\/manga\/[^/]+\/like$/ },
  { methods: READ, pattern: /^\/api\/my-library$/ },
  { methods: new Set(['GET', 'HEAD', 'POST', 'DELETE']), pattern: /^\/api\/my-library\/[^/]+$/ },
  { methods: READ, pattern: /^\/api\/me\/engagement$/ },
  { methods: new Set(['GET', 'HEAD', 'PUT']), pattern: /^\/api\/reading-progress$/ },
  { methods: READ, pattern: /^\/api\/reading-progress\/[^/]+$/ },
  { methods: new Set(['GET', 'HEAD', 'PUT']), pattern: /^\/api\/reading-preferences$/ },
  { methods: new Set(['DELETE']), pattern: /^\/api\/reading-preferences\/[^/]+$/ },
  { methods: READ, pattern: /^\/api\/users\/me$/ },
  { methods: new Set(['PUT']), pattern: /^\/api\/users\/me\/preferences$/ },
  { methods: new Set(['GET', 'HEAD', 'POST']), pattern: /^\/api\/proposals$/ },
  { methods: new Set(['GET', 'HEAD', 'POST']), pattern: /^\/api\/reports$/ },
  { methods: new Set(['GET', 'HEAD', 'POST']), pattern: /^\/api\/app-reports$/ }
]

export function hasUnsafePathTraversal(apiPath: string): boolean {
  const withoutQuery = apiPath.split(/[?#]/)[0] ?? apiPath
  if (/[\0\\]/.test(withoutQuery) || /\/\//.test(withoutQuery)) {
    return true
  }
  if (/%2e|%2f|%5c|%00/i.test(withoutQuery)) {
    return true
  }
  const segments = withoutQuery.split('/')
  if (segments.some(seg => seg === '.' || seg === '..')) {
    return true
  }
  try {
    const decoded = decodeURIComponent(withoutQuery)
    if (/[\0\\]/.test(decoded) || /\/\//.test(decoded)) {
      return true
    }
    const decodedSegments = decoded.split('/')
    if (decodedSegments.some(seg => seg === '.' || seg === '..')) {
      return true
    }
  } catch {
    return true
  }
  return false
}

export function normalizeBffApiPath(apiPath: string): string {
  const withoutQuery = apiPath.split(/[?#]/)[0] ?? apiPath
  const withLeading = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`
  if (withLeading.length > 1 && withLeading.endsWith('/')) {
    return withLeading.slice(0, -1)
  }
  return withLeading
}

export function isAllowedBffRequest(method: string, apiPath: string): boolean {
  if (hasUnsafePathTraversal(apiPath)) {
    return false
  }
  const verb = method.toUpperCase()
  const pathname = normalizeBffApiPath(apiPath)
  // Dashboard Better Auth admin plugin lives under /api/auth/admin — not a reader surface.
  if (/^\/api\/auth\/admin(?:\/|$)/.test(pathname)) {
    return false
  }
  for (const rule of RULES) {
    if (rule.pattern.test(pathname) && rule.methods.has(verb)) {
      return true
    }
  }
  return false
}
