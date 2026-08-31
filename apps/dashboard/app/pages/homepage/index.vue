<template>
  <UPage>
    <UPageHeader
      title="Homepage"
      description="Curate the reader landing page: featured title, Staff Picks, section order, and labels."
    >
      <template #trailing>
        <UButton
          label="Save"
          icon="i-lucide-save"
          :loading="saving"
          :disabled="pending || !draft.length"
          @click="save"
        />
      </template>
    </UPageHeader>

    <UPageBody class="space-y-6">
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        title="Could not load homepage"
        description="Try again in a moment."
      />

      <UCard
        v-for="(section, index) in draft"
        :key="section.id"
        variant="subtle"
      >
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
                {{ section.type }}
              </p>
              <h2 class="font-semibold">
                {{ section.title || section.id }}
              </h2>
            </div>
            <div class="flex items-center gap-2">
              <UButton
                icon="i-lucide-chevron-up"
                variant="ghost"
                size="sm"
                :disabled="index === 0"
                @click="move(index, -1)"
              />
              <UButton
                icon="i-lucide-chevron-down"
                variant="ghost"
                size="sm"
                :disabled="index === draft.length - 1"
                @click="move(index, 1)"
              />
              <USwitch
                v-model="section.enabled"
                label="Enabled"
              />
            </div>
          </div>

          <div class="grid sm:grid-cols-2 gap-3">
            <UFormField label="Overline">
              <UInput v-model="section.overline" />
            </UFormField>
            <UFormField label="Title">
              <UInput v-model="section.title" />
            </UFormField>
          </div>

          <div
            v-if="section.id === 'featured' || section.id === 'staff_picks'"
            class="space-y-3"
          >
            <UFormField :label="section.id === 'featured' ? 'Featured title' : 'Staff Picks'">
              <UInput
                v-model="search[section.id]"
                icon="i-lucide-search"
                placeholder="Search library titles…"
                @update:model-value="() => searchLibrary(section.id)"
              />
            </UFormField>
            <ul
              v-if="(results[section.id] ?? []).length > 0"
              class="divide-y divide-default rounded-md border border-default"
            >
              <li
                v-for="hit in results[section.id]"
                :key="hit.id"
                class="flex items-center justify-between gap-3 px-3 py-2"
              >
                <span class="truncate text-sm">{{ hit.title }}</span>
                <UButton
                  size="xs"
                  variant="outline"
                  label="Add"
                  @click="addManga(section, hit)"
                />
              </li>
            </ul>
            <div class="flex flex-wrap gap-2">
              <UBadge
                v-for="(item, mangaIndex) in section.manga"
                :key="item.id"
                variant="subtle"
                class="gap-1"
              >
                {{ item.title }}
                <UButton
                  icon="i-lucide-x"
                  size="xs"
                  variant="ghost"
                  square
                  @click="removeManga(section, mangaIndex)"
                />
              </UBadge>
            </div>
          </div>
        </div>
      </UCard>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import type { HomepageAdminResponse, HomepageAdminSection, MangaListItem } from '@skald-scan/shared'
import { HOMEPAGE_CURATED_RAIL_MAX } from '@skald-scan/shared'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: 'Homepage — Skald Scan Dashboard' })

const toast = useToast()
const saving = ref(false)
const search = ref<Record<string, string>>({ featured: '', staff_picks: '' })
const results = ref<Record<string, MangaListItem[]>>({ featured: [], staff_picks: [] })
let searchTimer: ReturnType<typeof setTimeout> | null = null

const { data, pending, error, refresh } = await useFetch<HomepageAdminResponse>('/api/admin/homepage')
const draft = ref<HomepageAdminSection[]>([])

watch(data, (value) => {
  draft.value = value?.sections.map(section => ({
    ...section,
    manga: [...section.manga],
    mangaIds: [...section.mangaIds]
  })) ?? []
}, { immediate: true })

function move(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= draft.value.length) return
  const copy = [...draft.value]
  const [row] = copy.splice(index, 1)
  copy.splice(target, 0, row!)
  draft.value = copy.map((section, sortOrder) => ({ ...section, sortOrder }))
}

function addManga(section: HomepageAdminSection, hit: MangaListItem) {
  if (section.id === 'featured') {
    section.manga = [{ id: hit.id, title: hit.title, coverUrl: hit.coverUrl }]
    section.mangaIds = [hit.id]
    results.value.featured = []
    return
  }
  if (section.mangaIds.includes(hit.id)) return
  if (section.mangaIds.length >= HOMEPAGE_CURATED_RAIL_MAX) return
  section.manga.push({ id: hit.id, title: hit.title, coverUrl: hit.coverUrl })
  section.mangaIds.push(hit.id)
}

function removeManga(section: HomepageAdminSection, mangaIndex: number) {
  section.manga.splice(mangaIndex, 1)
  section.mangaIds.splice(mangaIndex, 1)
}

function searchLibrary(sectionId: string) {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(async () => {
    const q = search.value[sectionId]?.trim()
    if (!q) {
      results.value[sectionId] = []
      return
    }
    const response = await $fetch<{ manga: MangaListItem[] }>('/api/manga', { query: { q, limit: 8 } })
    results.value[sectionId] = response.manga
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
  } catch {
    toast.add({ title: 'Could not save homepage', color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>
