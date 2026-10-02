export default defineNuxtPlugin(() => {
  const { $pwa } = useNuxtApp()

  function checkForAppUpdate() {
    if (!navigator.onLine) return
    void $pwa?.getSWRegistration()?.update()
  }

  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForAppUpdate()
  })
  useEventListener(window, 'focus', checkForAppUpdate)
})
