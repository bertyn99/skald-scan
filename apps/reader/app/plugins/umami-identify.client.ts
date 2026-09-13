export default defineNuxtPlugin(() => {
  const { user, loggedIn, ready } = useUserSession()

  watch(
    () => {
      if (!ready.value || !loggedIn.value) {
        return null
      }
      return user.value?.id ?? null
    },
    (id) => {
      if (!id) {
        return
      }
      umIdentify(id)
    },
    { immediate: true }
  )
})
