import { firstImportLanguages, Language } from '@skald-scan/shared'

import { sourceDescriptor } from './sources'

export function resolveFirstImportLanguages(sourceId: string): string[] {
  return firstImportLanguages(
    sourceDescriptor(sourceId)?.defaultLanguages ?? [Language.En]
  )
}
