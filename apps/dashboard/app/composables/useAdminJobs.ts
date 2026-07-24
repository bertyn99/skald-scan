import type { JobsResponse } from '~/types/admin-jobs'

/**
 * Load admin job history once. Queue/status filtering is client-side so the
 * jobs table can update without refetching or re-rendering summary cards.
 */
export function useAdminJobs() {
  const { data, error, refresh, status } = useFetch<JobsResponse>('/api/admin/jobs')

  const isInitialLoading = computed(() => status.value === 'pending' && data.value == null)

  const isRefreshing = ref(false)

  async function refreshJobs() {
    isRefreshing.value = true
    try {
      await refresh()
    } finally {
      isRefreshing.value = false
    }
  }

  const summary = computed(() => data.value?.summary)
  const summarySampleSize = computed(() => data.value?.summarySampleSize ?? 0)
  const allJobs = computed(() => data.value?.jobs ?? [])
  const syncErrors = computed(() => data.value?.syncErrors ?? [])

  const summaryNote = computed(() => {
    const sampleSize = summarySampleSize.value
    if (sampleSize === 0) {
      return undefined
    }
    return `Queue totals are computed from the ${sampleSize} most recent jobs.`
  })

  return {
    data,
    error,
    status,
    isInitialLoading,
    isRefreshing,
    refreshJobs,
    summary,
    summarySampleSize,
    summaryNote,
    allJobs,
    syncErrors
  }
}
