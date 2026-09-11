import type {
  MemberAppReportsResponse,
  MemberCatalogProposalsResponse,
  MemberCatalogReportsResponse,
  SubmitAppReportRequest,
  SubmitAppReportResponse,
  SubmitCatalogProposalRequest,
  SubmitCatalogProposalResponse,
  SubmitCatalogReportRequest,
  SubmitCatalogReportResponse
} from '@skald-scan/shared'

import { dashboardApi } from '~/utils/dashboardApi'

export function useCatalogInbox() {
  const { authedFetch } = useAuthedFetch()

  function submitProposal(body: SubmitCatalogProposalRequest) {
    return authedFetch<SubmitCatalogProposalResponse>(dashboardApi('/proposals'), {
      method: 'POST',
      body
    })
  }

  function listMyProposals() {
    return authedFetch<MemberCatalogProposalsResponse>(dashboardApi('/proposals'))
  }

  function submitReport(body: SubmitCatalogReportRequest) {
    return authedFetch<SubmitCatalogReportResponse>(dashboardApi('/reports'), {
      method: 'POST',
      body
    })
  }

  function listMyReports() {
    return authedFetch<MemberCatalogReportsResponse>(dashboardApi('/reports'))
  }

  function submitAppReport(body: SubmitAppReportRequest) {
    return authedFetch<SubmitAppReportResponse>(dashboardApi('/app-reports'), {
      method: 'POST',
      body
    })
  }

  function listMyAppReports() {
    return authedFetch<MemberAppReportsResponse>(dashboardApi('/app-reports'))
  }

  return {
    submitProposal,
    listMyProposals,
    submitReport,
    listMyReports,
    submitAppReport,
    listMyAppReports
  }
}
