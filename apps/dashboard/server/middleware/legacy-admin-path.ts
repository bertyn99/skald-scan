import { defineEventHandler, getRequestURL, sendRedirect } from 'h3'

/**
 * UI routes used to live under /admin/*. After moving the dashboard to
 * admin.skaldscan.com they live at the root. Keep old bookmarks working.
 * Does not touch /api/admin/* (different prefix).
 */
export default defineEventHandler((event) => {
  const path = getRequestURL(event).pathname
  if (path !== '/admin' && !path.startsWith('/admin/')) {
    return
  }

  const target = path === '/admin' ? '/' : path.slice('/admin'.length) || '/'
  const search = getRequestURL(event).search
  return sendRedirect(event, `${target}${search}`, 301)
})
