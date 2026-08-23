import { createMemberCatalog } from '~/utils/member-catalog'

export function useMemberCatalog() {
  const { isMember } = useMemberAccess()
  const { authedFetch } = useAuthedFetch()

  return createMemberCatalog({
    get isMember() {
      return isMember.value
    },
    request: authedFetch
  })
}
