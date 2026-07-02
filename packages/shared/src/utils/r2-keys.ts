const sanitizePathSegment = (value: string): string => value.trim().replaceAll('/', '-')

export const buildPageR2Key = (mangaId: string, chapterId: string, pageNumber: number): string =>
  `manga/${sanitizePathSegment(mangaId)}/chapters/${sanitizePathSegment(chapterId)}/pages/${pageNumber}.webp`

export const buildCoverR2Key = (mangaId: string): string =>
  `manga/${sanitizePathSegment(mangaId)}/cover.webp`

export const buildTempZipR2Key = (jobId: string): string =>
  `temp/${sanitizePathSegment(jobId)}.zip`

export const buildVariantR2Key = (baseKey: string, width: number): string => {
  const dotIndex = baseKey.lastIndexOf('.')
  if (dotIndex === -1) {
    return `${baseKey}_${width}w`
  }
  return `${baseKey.slice(0, dotIndex)}_${width}w${baseKey.slice(dotIndex)}`
}
