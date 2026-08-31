import { HomepageSectionType } from '@skald-scan/shared'

export type HomepageSectionMode = 'hero' | 'curated' | 'automatic'

export type HomepageSectionKind = {
  label: string
  mode: HomepageSectionMode
  hint: string
}

export function homepageSectionKind(type: HomepageSectionType): HomepageSectionKind {
  switch (type) {
    case HomepageSectionType.Featured:
      return {
        label: 'Hero',
        mode: 'hero',
        hint: 'Large banner at the top of the reader home. Pick one title.'
      }
    case HomepageSectionType.ContinueReading:
      return {
        label: 'Continue reading',
        mode: 'automatic',
        hint: 'Filled from each signed-in reader\'s progress. Guests do not see this block.'
      }
    case HomepageSectionType.CuratedRail:
      return {
        label: 'Staff picks',
        mode: 'curated',
        hint: 'A hand-picked row of covers. Search the library to add titles.'
      }
    case HomepageSectionType.AlgoPopular:
      return {
        label: 'Popular',
        mode: 'automatic',
        hint: 'Filled from catalog popularity. No manual picks.'
      }
    case HomepageSectionType.AlgoRising:
      return {
        label: 'Rising',
        mode: 'automatic',
        hint: 'Filled from recent engagement. No manual picks.'
      }
    case HomepageSectionType.AlgoGenres:
      return {
        label: 'Genres',
        mode: 'automatic',
        hint: 'Filled from genre inventory. No manual picks.'
      }
    default: {
      const _exhaustive: never = type
      return _exhaustive
    }
  }
}
