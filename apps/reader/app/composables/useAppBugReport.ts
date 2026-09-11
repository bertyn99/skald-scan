export function useAppBugReport() {
  const open = useState('app-bug-report-open', () => false)
  const submittedAt = useState('app-bug-report-submitted-at', () => 0)

  function openReport() {
    open.value = true
  }

  function markSubmitted() {
    submittedAt.value = Date.now()
  }

  function captureViewport(): string | undefined {
    if (!import.meta.client) return undefined
    return `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`
  }

  return { open, submittedAt, openReport, markSubmitted, captureViewport }
}
