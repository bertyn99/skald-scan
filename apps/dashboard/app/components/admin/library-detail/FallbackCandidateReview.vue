<script setup lang="ts">
import { externalCoverProxyUrl } from '~/utils/mangaCover'

export interface FallbackCandidate {
  sourceId: string
  sourceMangaId: string
  title: string
  description: string | null
  descriptionSource: 'search' | 'detail' | 'missing'
  coverUrl: string | null
  score: number
  titleScore: number
  descriptionScore: number
  tier: 'high' | 'mid' | 'low'
  reason: string
}

const props = defineProps<{
  mangaId: string
  libraryDescription: string | null
  candidates: FallbackCandidate[]
  linkingKey: string | null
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
</script>

<template>
  <UCard
    v-if="candidates.length > 0"
    variant="subtle"
    class="mt-4"
  >
    <div class="space-y-4">
      <div>
        <h3 class="text-sm font-semibold text-highlighted">
          Suggested sources
        </h3>
        <p class="text-xs text-muted mt-0.5">
          Review titles and descriptions before linking.
        </p>
      </div>

      <div
        v-if="libraryDescription"
        class="rounded-lg border border-default bg-elevated/40 p-3"
      >
        <p class="text-xs font-medium text-muted mb-1">
          Library description
        </p>
        <p class="text-sm text-default line-clamp-4">
          {{ libraryDescription }}
        </p>
      </div>

      <div class="space-y-3">
        <div
          v-for="candidate in candidates"
          :key="candidateKey(candidate)"
          class="rounded-lg border border-default p-3 space-y-3"
        >
          <div class="flex gap-3">
            <div class="size-16 shrink-0 rounded-md overflow-hidden bg-elevated">
              <img
                v-if="coverUrl(candidate)"
                :src="coverUrl(candidate)!"
                :alt="candidate.title"
                class="size-full object-cover"
              >
              <div
                v-else
                class="size-full flex items-center justify-center text-muted"
              >
                <UIcon
                  name="i-lucide-image"
                  class="size-5"
                />
              </div>
            </div>

            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-sm font-medium text-highlighted truncate">
                    {{ candidate.title }}
                  </p>
                  <p class="text-xs text-muted">
                    {{ candidate.sourceId }} · {{ candidate.reason }}
                  </p>
                </div>
                <UButton
                  size="xs"
                  color="primary"
                  label="Link"
                  :loading="linkingKey === candidateKey(candidate)"
                  :disabled="linkingKey !== null"
                  @click="emit('link', candidate)"
                />
              </div>

              <div class="flex flex-wrap gap-2 text-xs text-muted">
                <span>Match {{ scorePercent(candidate.score) }}</span>
                <span>Title {{ scorePercent(candidate.titleScore) }}</span>
                <span>Description {{ scorePercent(candidate.descriptionScore) }}</span>
              </div>

              <UBadge
                v-if="candidate.descriptionSource === 'missing' || !candidate.description"
                color="warning"
                variant="subtle"
                size="xs"
              >
                Description missing — verify carefully
              </UBadge>
            </div>
          </div>

          <div
            v-if="candidate.description"
            class="rounded-md bg-elevated/40 p-2"
          >
            <p class="text-xs font-medium text-muted mb-1">
              Candidate description
            </p>
            <p class="text-sm text-default line-clamp-4">
              {{ candidate.description }}
            </p>
          </div>
        </div>
      </div>
    </div>
  </UCard>
</template>
