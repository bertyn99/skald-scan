export default defineNuxtPlugin(() => {
  const { $pwa } = useNuxtApp()

  let reloading = false

  function checkForAppUpdate() {
    if (!navigator.onLine) return
    void $pwa?.getSWRegistration()?.update()
  }

  function reloadToNewVersion() {
    if (reloading) return
    reloading = true
    window.location.reload()
  }

  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForAppUpdate()
  })
  useEventListener(window, 'focus', checkForAppUpdate)

  if ('serviceWorker' in navigator) {
    useEventListener(navigator.serviceWorker, 'controllerchange', reloadToNewVersion)
  }

  watch(() => $pwa?.needRefresh, (need) => {
    if (!need) return
    void $pwa?.updateServiceWorker(true)
  })
})
