<script setup lang="ts">
import { externalCoverProxyUrl } from '~/utils/mangaCover'
import type { FallbackCandidate } from '~/utils/manga-ops'

export type { FallbackCandidate }

const props = defineProps<{
  mangaId: string
  libraryDescription: string | null
  candidates: FallbackCandidate[]
  linkingKey: string | null
  discovering?: boolean
}>()

const emit = defineEmits<{
  link: [candidate: FallbackCandidate]
}>()

function candidateKey(candidate: FallbackCandidate): string {
  return `${candidate.sourceId}:${candidate.sourceMangaId}`
}

function scorePercent(value: number): string {
  return `${Math.round(value * 100)}%`
}

function coverUrl(candidate: FallbackCandidate): string | null {
  return externalCoverProxyUrl(candidate.coverUrl)
}

function sourceLabel(candidate: FallbackCandidate): string {
  return candidate.sourceName || candidate.sourceId
}

function chapterLabel(count: number | null | undefined): string {
  if (count == null) return 'Chapters unknown'
  return count === 1 ? '1 chapter' : `${count.toLocaleString()} chapters`
}

function matchBadgeColor(score: number): 'success' | 'primary' | 'warning' | 'neutral' {
  if (score >= 0.75) return 'success'
  if (score >= 0.55) return 'primary'
  if (score >= 0.4) return 'warning'
  return 'neutral'
}
</script>

<template>
  <UCard
    v-if="discovering || candidates.length > 0"
    variant="subtle"
    class="mt-4 corners"
  >
    <div class="space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="text-sm font-semibold text-highlighted">
              Suggested sources
            </h3>
            <UBadge
              v-if="candidates.length > 0"
              color="neutral"
              variant="subtle"
              size="xs"
            >
              {{ candidates.length }} to review
            </UBadge>
          </div>
          <p class="text-xs text-muted mt-0.5 max-w-prose">
            Compare titles, chapter counts, and descriptions against your library entry before linking.
          </p>
        </div>
        <UIcon
          v-if="discovering"
          name="i-lucide-loader-circle"
          class="size-4 shrink-0 text-primary animate-spin"
        />
      </div>

      <div
        v-if="libraryDescription"
        class="rounded-lg border border-default bg-elevated/30 p-3"
      >
        <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-toned mb-1.5">
          Library description
        </p>
        <p class="text-sm text-default leading-relaxed line-clamp-4">
          {{ libraryDescription }}
        </p>
      </div>

      <div
        v-if="discovering && candidates.length === 0"
        class="space-y-3"
      >
        <USkeleton
          v-for="i in 2"
          :key="i"
          class="h-36 w-full rounded-lg"
        />
      </div>

      <div
        v-else
        class="space-y-3"
      >
        <article
          v-for="candidate in candidates"
          :key="candidateKey(candidate)"
          class="rounded-lg border border-default bg-default/40 overflow-hidden"
        >
          <div class="flex flex-col sm:flex-row">
            <div class="relative shrink-0 sm:w-28 bg-elevated">
              <div class="aspect-[3/4] sm:h-full sm:min-h-[9.5rem] sm:aspect-auto">
                <img
                  v-if="coverUrl(candidate)"
                  :src="coverUrl(candidate)!"
                  :alt="candidate.title"
                  class="size-full object-cover"
                >
                <div
                  v-else
                  class="size-full flex flex-col items-center justify-center gap-1 text-muted p-3"
                >
                  <UIcon
                    name="i-lucide-book-image"
                    class="size-6"
                  />
                  <span class="text-[10px] text-center leading-tight">No cover</span>
                </div>
              </div>
            </div>

            <div class="min-w-0 flex-1 p-3 sm:p-4 space-y-3">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0 space-y-1.5">
                  <p class="text-sm font-semibold text-highlighted leading-snug">
                    {{ candidate.title }}
                  </p>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <UBadge
                      color="neutral"
                      variant="subtle"
                      size="xs"
                    >
                      {{ sourceLabel(candidate) }}
                    </UBadge>
                    <UBadge
                      color="neutral"
                      variant="outline"
                      size="xs"
                      class="tabular-nums"
                    >
                      <UIcon
                        name="i-lucide-layers"
                        class="size-3 mr-0.5"
                      />
                      {{ chapterLabel(candidate.chapterCount) }}
                    </UBadge>
                  </div>
                  <p class="text-xs text-muted">
                    {{ candidate.reason }}
                  </p>
                </div>

                <UButton
                  size="sm"
                  color="primary"
                  icon="i-lucide-link-2"
                  label="Link"
                  class="shrink-0"
                  :loading="linkingKey === candidateKey(candidate)"
                  :disabled="linkingKey !== null"
                  @click="emit('link', candidate)"
                />
              </div>

              <div class="flex flex-wrap gap-2">
                <UBadge
                  :color="matchBadgeColor(candidate.score)"
                  variant="subtle"
                  size="xs"
                  class="tabular-nums"
                >
                  Match {{ scorePercent(candidate.score) }}
                </UBadge>
                <UBadge
                  color="neutral"
                  variant="outline"
                  size="xs"
                  class="tabular-nums"
                >
                  Title {{ scorePercent(candidate.titleScore) }}
                </UBadge>
                <UBadge
                  color="neutral"
                  variant="outline"
                  size="xs"
                  class="tabular-nums"
                >
                  Description {{ scorePercent(candidate.descriptionScore) }}
                </UBadge>
              </div>

              <UAlert
                v-if="candidate.descriptionSource === 'missing' || !candidate.description"
                color="warning"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                title="Description missing"
                description="Verify this listing manually before linking."
                :ui="{ title: 'text-xs', description: 'text-xs' }"
              />

              <div
                v-if="candidate.description"
                class="rounded-md border border-default/60 bg-elevated/20 p-2.5"
              >
                <p class="font-mono text-[10px] uppercase tracking-[0.14em] text-toned mb-1">
                  Candidate description
                </p>
                <p class="text-sm text-default leading-relaxed line-clamp-4">
                  {{ candidate.description }}
                </p>
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>
  </UCard>
</template>
