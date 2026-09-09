export default defineNuxtPlugin((nuxtApp) => {
  const { ready, fetchSession } = useUserSession()

  // Client-only mode skips the module's SSR session plugin. Wait until the
  // Better Auth client exists, then hydrate (or mark guest) so `ready` flips.
  nuxtApp.hook('app:mounted', async () => {
    if (ready.value) {
      return
    }
    await fetchSession()
  })
})
