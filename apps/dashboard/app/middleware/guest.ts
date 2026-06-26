import { useAuthClient } from '../composables/useAuthClient'

export default defineNuxtRouteMiddleware(async () => {
  const authClient = useAuthClient()
  const { data: session } = await authClient.getSession({
    fetchOptions: { headers: useRequestHeaders(['cookie']) }
  })

  const user = session?.user as { role?: string } | undefined

  if (user?.role === 'admin') {
    return navigateTo('/admin')
  }
})
