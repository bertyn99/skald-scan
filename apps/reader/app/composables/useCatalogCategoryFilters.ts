import { CANONICAL_GENRES, DISCOVER_GENRE_RAIL_ORDER } from '@skald-scan/shared'

export type CatalogCategoryFilter = {
  slug: string
  label: string
}

/** Genre category pills for Browse / Search — always available from canonical taxonomy. */
export function useCatalogCategoryFilters(initialSlug = '') {
  const selectedCategory = ref(initialSlug)

  const categories = computed<CatalogCategoryFilter[]>(() => {
    const bySlug = new Map(CANONICAL_GENRES.map(c => [c.slug, c]))
    const ordered: CatalogCategoryFilter[] = []

    for (const slug of DISCOVER_GENRE_RAIL_ORDER) {
      const cat = bySlug.get(slug)
      if (cat) {
        ordered.push({ slug: cat.slug, label: cat.label })
        bySlug.delete(slug)
      }
    }

    for (const cat of bySlug.values()) {
      ordered.push({ slug: cat.slug, label: cat.label })
    }

    return ordered
  })

  function setCategory(slug: string) {
    if (selectedCategory.value === slug) return false
    selectedCategory.value = slug
    return true
  }

  return {
    categories,
    selectedCategory,
    setCategory
  }
}
