import type { MangaSearchGroup, SourceSearchBatch } from '~/components/admin/import-page/types'

const RESULTS_PAGE_SIZE = 12

export function useImportPagination(
  groups: Ref<MangaSearchGroup[]>,
  results: Ref<SourceSearchBatch[]>,
  viewMode: Ref<'grouped' | 'source'>
) {
  const visibleCount = ref(RESULTS_PAGE_SIZE)
  const loadMoreSentinel = ref<HTMLElement | null>(null)

  const groupedEntryCount = computed(() =>
    groups.value.reduce((sum, group) => sum + group.entries.length, 0)
  )

  const totalResults = computed(() =>
    results.value.reduce((sum, batch) => sum + batch.results.length, 0)
    || groups.value.reduce((sum, group) => sum + group.entries.length, 0)
  )

  const hasAnyError = computed(() =>
    results.value.some(batch => batch.error)
  )

  const displayedGroups = computed(() => {
    let remaining = visibleCount.value
    const output: MangaSearchGroup[] = []

    for (const group of groups.value) {
      if (remaining <= 0) {
        break
      }

      if (group.entries.length <= remaining) {
        output.push(group)
        remaining -= group.entries.length
        continue
      }

      output.push({
        ...group,
        entries: group.entries.slice(0, remaining)
      })
      remaining = 0
    }

    return output
  })

  const displayedBatches = computed(() => {
    let remaining = visibleCount.value
    const output: SourceSearchBatch[] = []

    for (const batch of results.value) {
      if (remaining <= 0) {
        break
      }

      if (batch.results.length <= remaining) {
        output.push(batch)
        remaining -= batch.results.length
        continue
      }

      output.push({
        ...batch,
        results: batch.results.slice(0, remaining)
      })
      remaining = 0
    }

    return output
  })

  const totalVisibleItems = computed(() =>
    viewMode.value === 'grouped' ? groupedEntryCount.value : totalResults.value
  )

  const hasMoreResults = computed(() =>
    visibleCount.value < totalVisibleItems.value
  )

  function loadMoreResults() {
    if (!hasMoreResults.value) {
      return
    }

    visibleCount.value = Math.min(
      visibleCount.value + RESULTS_PAGE_SIZE,
      totalVisibleItems.value
    )
  }

  watch(viewMode, () => {
    visibleCount.value = RESULTS_PAGE_SIZE
  })

  let loadMoreObserver: IntersectionObserver | null = null

  onMounted(() => {
    loadMoreObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some(entry => entry.isIntersecting)) {
          loadMoreResults()
        }
      },
      { rootMargin: '240px 0px' }
    )
  })

  watch(loadMoreSentinel, (element, _, onCleanup) => {
    if (!loadMoreObserver) {
      return
    }

    if (element) {
      loadMoreObserver.observe(element)
      onCleanup(() => loadMoreObserver?.unobserve(element))
    }
  })

  onUnmounted(() => {
    loadMoreObserver?.disconnect()
  })

  function resetPagination() {
    visibleCount.value = RESULTS_PAGE_SIZE
  }

  return {
    loadMoreSentinel,
    totalResults,
    hasAnyError,
    displayedGroups,
    displayedBatches,
    hasMoreResults,
    resetPagination
  }
}
