const searchOpen = ref(false)

export function useSearchCommand() {
  function openSearch() {
    searchOpen.value = true
  }

  function closeSearch() {
    searchOpen.value = false
  }

  function toggleSearch() {
    searchOpen.value = !searchOpen.value
  }

  return {
    searchOpen,
    openSearch,
    closeSearch,
    toggleSearch
  }
}
