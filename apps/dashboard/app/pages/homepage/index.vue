<template>
  <UPage>
    <UPageHeader
      title="Homepage"
      description="Choose what readers see first. Reorder sections, pin a hero title, and fill Staff Picks."
      :ui="{ title: 'font-display tracking-wide' }"
    >
      <template #headline>
        <span class="font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
          Landing
        </span>
      </template>
      <template #links>
        <UBadge
          v-if="dirty"
          color="warning"
          variant="subtle"
        >
          Unsaved
        </UBadge>
        <UButton
          label="Save"
          icon="i-lucide-save"
          :loading="saving"
          :disabled="pending || !draft.length || !dirty"
          @click="save"
        />
      </template>
    </UPageHeader>

    <UPageBody class="space-y-6">
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-alert-circle"
        title="Could not load homepage"
        description="The section list failed to load."
        :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refresh() }]"
      />

      <div
        v-else-if="pending && !draft.length"
        class="space-y-4"
      >
        <USkeleton
          v-for="i in 6"
          :key="i"
          class="h-40 rounded-md"
        />
      </div>

      <template v-else>
        <UCard variant="subtle">
          <p class="text-sm font-medium text-highlighted">
            Reader order
          </p>
          <p class="text-xs text-muted mt-0.5">
            This is the stack on the reader home. Hidden sections stay out of the page.
          </p>
          <ol class="mt-3 space-y-1">
            <li
              v-for="(section, index) in draft"
              :key="section.id"
            >
              <button
                type="button"
                class="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-elevated"
                :class="section.enabled ? 'text-highlighted' : 'text-muted'"
                @click="scrollToSection(section.id)"
              >
                <span class="font-mono text-xs tabular-nums text-muted w-4">
                  {{ index + 1 }}
                </span>
                <span class="truncate">
                  {{ section.title }}
                </span>
                <span class="ms-auto text-xs text-muted shrink-0">
                  {{ homepageSectionKind(section.type).label }}
                  <template v-if="!section.enabled">
                    · hidden
                  </template>
                  <template v-else-if="section.id === 'staff_picks'">
                    · {{ section.manga.length }}
                  </template>
                </span>
              </button>
            </li>
          </ol>
        </UCard>

        <UCard
          v-for="(section, index) in draft"
          :id="`section-${section.id}`"
          :key="section.id"
          variant="subtle"
          :class="section.enabled ? '' : 'opacity-70'"
        >
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    :color="kindBadgeColor(section.type)"
                    variant="subtle"
                    size="sm"
                  >
                    {{ homepageSectionKind(section.type).label }}
                  </UBadge>
                  <UBadge
                    v-if="!section.enabled"
                    color="neutral"
                    variant="outline"
                    size="sm"
                  >
                    Hidden from readers
                  </UBadge>
                </div>
                <p class="text-sm text-muted">
                  {{ homepageSectionKind(section.type).hint }}
                </p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <UButton
                  icon="i-lucide-chevron-up"
                  variant="ghost"
                  size="sm"
                  :disabled="index === 0"
                  :aria-label="`Move ${section.title} up`"
                  @click="move(index, -1)"
                />
                <UButton
                  icon="i-lucide-chevron-down"
                  variant="ghost"
                  size="sm"
                  :disabled="index === draft.length - 1"
                  :aria-label="`Move ${section.title} down`"
                  @click="move(index, 1)"
                />
                <USwitch
                  :model-value="section.enabled"
                  label="Enabled"
                  @update:model-value="(enabled: boolean) => setEnabled(section.id, enabled)"
                />
              </div>
            </div>

            <div class="grid sm:grid-cols-2 gap-3">
              <UFormField
                label="Small label"
                description="Tiny line above the heading on the reader."
              >
                <UInput
                  v-model="section.overline"
                  :placeholder="section.id === 'featured' ? 'Featured' : 'Optional'"
                />
              </UFormField>
              <UFormField
                label="Heading"
                description="Section title readers see."
              >
                <UInput
                  v-model="section.title"
                  :placeholder="section.title || 'Heading'"
                />
              </UFormField>
            </div>

            <div
              v-if="section.id === 'featured'"
              class="space-y-3"
            >
              <AdminHomepageMangaRow
                v-if="section.manga[0]"
                :manga-id="section.manga[0].id"
                :title="section.manga[0].title"
                :cover-url="section.manga[0].coverUrl"
              >
                <template #actions>
                  <UButton
                    icon="i-lucide-x"
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    :aria-label="`Remove ${section.manga[0].title} from the hero`"
                    @click.stop="removeManga(section.id, 0)"
                  />
                </template>
              </AdminHomepageMangaRow>
              <UEmpty
                v-else
                icon="i-lucide-image"
                title="No hero title yet"
                description="Search the library and pin one series to the top of the reader home."
                variant="subtle"
                size="sm"
              />
              <UFormField :label="section.manga[0] ? 'Replace hero title' : 'Pin a title'">
                <UInput
                  v-model="search.featured"
                  icon="i-lucide-search"
                  placeholder="Search library titles"
                  :loading="searching.featured"
                  @update:model-value="() => searchLibrary('featured')"
                />
              </UFormField>
              <ul
                v-if="visibleResults('featured', section).length > 0"
                class="divide-y divide-default rounded-md border border-default"
              >
                <li
                  v-for="hit in visibleResults('featured', section)"
                  :key="hit.id"
                  class="px-3 py-2"
                >
                  <AdminHomepageMangaRow
                    :manga-id="hit.id"
                    :title="hit.title"
                    :cover-url="hit.coverUrl"
                    :link="false"
                  >
                    <template #actions>
                      <UButton
                        size="xs"
                        variant="outline"
                        :label="section.manga[0] ? 'Use' : 'Pin'"
                        @click.stop="addManga(section.id, hit)"
                      />
                    </template>
                  </AdminHomepageMangaRow>
                </li>
              </ul>
            </div>

            <div
              v-else-if="section.id === 'staff_picks'"
              class="space-y-3"
            >
              <p class="text-xs text-muted">
                {{ section.manga.length }} of {{ HOMEPAGE_CURATED_RAIL_MAX }} titles
              </p>
              <ul
                v-if="section.manga.length > 0"
                class="divide-y divide-default rounded-md border border-default"
              >
                <li
                  v-for="(item, mangaIndex) in section.manga"
                  :key="item.id"
                  class="px-3 py-2"
                >
                  <AdminHomepageMangaRow
                    :manga-id="item.id"
                    :title="item.title"
                    :cover-url="item.coverUrl"
                  >
                    <template #actions>
                      <UButton
                        icon="i-lucide-chevron-up"
                        size="xs"
                        variant="ghost"
                        :disabled="mangaIndex === 0"
                        :aria-label="`Move ${item.title} earlier`"
                        @click.stop="moveManga(section.id, mangaIndex, -1)"
                      />
                      <UButton
                        icon="i-lucide-chevron-down"
                        size="xs"
                        variant="ghost"
                        :disabled="mangaIndex === section.manga.length - 1"
                        :aria-label="`Move ${item.title} later`"
                        @click.stop="moveManga(section.id, mangaIndex, 1)"
                      />
                      <UButton
                        icon="i-lucide-x"
                        size="xs"
                        variant="ghost"
                        :aria-label="`Remove ${item.title}`"
                        @click.stop="removeManga(section.id, mangaIndex)"
                      />
                    </template>
                  </AdminHomepageMangaRow>
                </li>
              </ul>
              <UEmpty
                v-else
                icon="i-lucide-library"
                title="No Staff Picks yet"
                description="Search the library to add covers to this row."
                variant="subtle"
                size="sm"
              />
              <UFormField
                label="Add titles"
                :error="section.manga.length >= HOMEPAGE_CURATED_RAIL_MAX ? `Staff Picks is full (${HOMEPAGE_CURATED_RAIL_MAX}).` : undefined"
              >
                <UInput
                  v-model="search.staff_picks"
                  icon="i-lucide-search"
                  placeholder="Search library titles"
                  :disabled="section.manga.length >= HOMEPAGE_CURATED_RAIL_MAX"
                  :loading="searching.staff_picks"
                  @update:model-value="() => searchLibrary('staff_picks')"
                />
              </UFormField>
              <ul
                v-if="visibleResults('staff_picks', section).length > 0"
                class="divide-y divide-default rounded-md border border-default"
              >
                <li
                  v-for="hit in visibleResults('staff_picks', section)"
                  :key="hit.id"
                  class="px-3 py-2"
                >
                  <AdminHomepageMangaRow
                    :manga-id="hit.id"
                    :title="hit.title"
                    :cover-url="hit.coverUrl"
                    :link="false"
                  >
                    <template #actions>
                      <UButton
                        size="xs"
                        variant="outline"
                        label="Add"
                        :disabled="section.mangaIds.length >= HOMEPAGE_CURATED_RAIL_MAX"
                        @click.stop="addManga(section.id, hit)"
                      />
                    </template>
                  </AdminHomepageMangaRow>
                </li>
              </ul>
            </div>
          </div>
        </UCard>
      </template>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import type { HomepageAdminResponse, HomepageAdminSection, MangaListItem } from '@skald-scan/shared'
import { HOMEPAGE_CURATED_RAIL_MAX, HomepageSectionType } from '@skald-scan/shared'
import { homepageSectionKind } from '~/utils/homepage-editor'

definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })
useHead({ title: 'Homepage — Skald Scan Dashboard' })

const toast = useToast()
const saving = ref(false)
const search = ref<Record<string, string>>({ featured: '', staff_picks: '' })
const searching = ref<Record<string, boolean>>({ featured: false, staff_picks: false })
const results = ref<Record<string, MangaListItem[]>>({ featured: [], staff_picks: [] })
const savedFingerprint = ref('')
let searchTimer: ReturnType<typeof setTimeout> | null = null

const { data, pending, error, refresh } = await useFetch<HomepageAdminResponse>('/api/admin/homepage')
const draft = ref<HomepageAdminSection[]>([])

function fingerprint(sections: HomepageAdminSection[]): string {
  return JSON.stringify(sections.map(section => ({
    id: section.id,
    type: section.type,
    overline: section.overline,
    title: section.title,
    enabled: section.enabled,
    sortOrder: section.sortOrder,
    mangaIds: section.mangaIds
  })))
}

const dirty = computed(() => fingerprint(draft.value) !== savedFingerprint.value)

watch(data, (value) => {
  draft.value = value?.sections.map(section => ({
    ...section,
    manga: [...section.manga],
    mangaIds: [...section.mangaIds]
  })) ?? []
  savedFingerprint.value = fingerprint(draft.value)
}, { immediate: true })

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

function kindBadgeColor(type: HomepageAdminSection['type']): 'primary' | 'neutral' {
  switch (type) {
    case HomepageSectionType.Featured:
    case HomepageSectionType.CuratedRail:
      return 'primary'
    case HomepageSectionType.ContinueReading:
    case HomepageSectionType.AlgoPopular:
    case HomepageSectionType.AlgoRising:
    case HomepageSectionType.AlgoGenres:
      return 'neutral'
    default: {
      const _exhaustive: never = type
      void _exhaustive
      return 'neutral'
    }
  }
}

function cloneDraft(): HomepageAdminSection[] {
  return draft.value.map(section => ({
    ...section,
    manga: [...section.manga],
    mangaIds: [...section.mangaIds]
  }))
}

function updateSection(
  sectionId: string,
  updater: (section: HomepageAdminSection) => void
) {
  const copy = cloneDraft()
  const target = copy.find(section => section.id === sectionId)
  if (!target) return
  updater(target)
  draft.value = copy
}

function scrollToSection(id: string) {
  document.getElementById(`section-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function move(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= draft.value.length) return
  const copy = cloneDraft()
  const [row] = copy.splice(index, 1)
  copy.splice(target, 0, row!)
  draft.value = copy.map((section, sortOrder) => ({ ...section, sortOrder }))
}

function moveManga(sectionId: string, index: number, delta: number) {
  updateSection(sectionId, (section) => {
    const target = index + delta
    if (target < 0 || target >= section.manga.length) return
    const [row] = section.manga.splice(index, 1)
    const [id] = section.mangaIds.splice(index, 1)
    section.manga.splice(target, 0, row!)
    section.mangaIds.splice(target, 0, id!)
  })
}

function visibleResults(sectionId: string, section: HomepageAdminSection): MangaListItem[] {
  const selected = new Set(section.mangaIds)
  return (results.value[sectionId] ?? []).filter(hit => !selected.has(hit.id))
}

function addManga(sectionId: string, hit: MangaListItem) {
  updateSection(sectionId, (section) => {
    const picked = { id: hit.id, title: hit.title, coverUrl: hit.coverUrl }
    if (sectionId === 'featured') {
      section.manga = [picked]
      section.mangaIds = [hit.id]
      return
    }
    if (section.mangaIds.includes(hit.id)) return
    if (section.mangaIds.length >= HOMEPAGE_CURATED_RAIL_MAX) return
    section.manga.push(picked)
    section.mangaIds.push(hit.id)
  })
  if (sectionId === 'featured') {
    results.value.featured = []
    search.value.featured = ''
    return
  }
  results.value.staff_picks = (results.value.staff_picks ?? []).filter(item => item.id !== hit.id)
}

function removeManga(sectionId: string, mangaIndex: number) {
  updateSection(sectionId, (section) => {
    section.manga.splice(mangaIndex, 1)
    section.mangaIds.splice(mangaIndex, 1)
  })
}

function setEnabled(sectionId: string, enabled: boolean) {
  updateSection(sectionId, (section) => {
    section.enabled = enabled
  })
}

function searchLibrary(sectionId: string) {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(async () => {
    const q = search.value[sectionId]?.trim()
    if (!q) {
      results.value[sectionId] = []
      searching.value[sectionId] = false
      return
    }
    searching.value[sectionId] = true
    try {
      const response = await $fetch<{ manga: MangaListItem[] }>('/api/manga', { query: { q, limit: 8 } })
      results.value[sectionId] = response.manga
    } catch {
      results.value[sectionId] = []
      toast.add({ title: 'Search failed', color: 'error' })
    } finally {
      searching.value[sectionId] = false
    }
  }, 250)
}

async function save() {
  saving.value = true
  try {
    await $fetch('/api/admin/homepage', {
      method: 'PUT',
      body: {
        sections: draft.value.map(section => ({
          id: section.id,
          type: section.type,
          overline: section.overline,
          title: section.title,
          enabled: section.enabled,
          sortOrder: section.sortOrder,
          mangaIds: section.mangaIds
        }))
      }
    })
    await refresh()
    toast.add({ title: 'Homepage saved', color: 'success' })
  } catch (err) {
    const description = err instanceof Error && err.message
      ? err.message
      : 'The layout could not be written. Try again.'
    toast.add({ title: 'Could not save homepage', description, color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>
