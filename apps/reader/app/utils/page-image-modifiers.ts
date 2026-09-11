export function pageImageSizes(input: {
  offline: boolean
  maxWidth: number
}): string | undefined {
  if (input.offline) {
    return undefined
  }
  if (input.maxWidth <= 400) {
    return 'xs:100vw'
  }
  if (input.maxWidth <= 800) {
    return 'xs:100vw sm:100vw'
  }
  return 'xs:100vw sm:100vw lg:100vw'
}
