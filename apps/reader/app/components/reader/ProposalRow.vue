<template>
  <NuxtLink
    v-if="fulfilled"
    :to="mangaPath"
    class="group block focus-visible:outline-none"
  >
    <UCard
      variant="subtle"
      :ui="{
        root: 'clip-cut-sm overflow-hidden ring-success/25 hover:ring-success/50 transition-all duration-200 group-hover:shadow-[0_4px_16px_rgba(0,0,0,0.4)] divide-y-0',
        body: 'p-4'
      }"
    >
      <div class="flex gap-4">
        <div class="corners w-16 h-24 shrink-0 overflow-hidden bg-hud">
          <span class="corner-tr" />
          <span class="corner-bl" />
          <img
            v-if="coverUrl"
            :src="coverUrl"
            :alt="displayTitle"
            class="w-full h-full object-cover"
            loading="lazy"
          >
          <div
            v-else
            class="w-full h-full flex items-center justify-center"
          >
            <UIcon
              name="i-lucide-book-open"
              class="w-6 h-6 text-primary/30"
            />
          </div>
        </div>

        <div class="flex-1 min-w-0 flex flex-col justify-center gap-1.5">
          <p class="font-mono text-[10px] uppercase tracking-[0.14em] text-success">
            In catalog
          </p>
          <h3 class="font-display font-semibold truncate text-highlighted group-hover:text-primary transition-colors">
            {{ displayTitle }}
          </h3>
          <p
            v-if="showRequestedAs"
            class="text-xs text-muted truncate"
          >
            Requested as "{{ proposal.title }}"
          </p>
          <p class="font-mono text-[10px] uppercase tracking-wider text-muted">
            {{ proposal.supporterCount }} supporter{{ proposal.supporterCount === 1 ? '' : 's' }}
          </p>
        </div>

        <div class="flex items-center shrink-0 gap-1 text-primary">
          <span class="hidden sm:inline font-display text-sm font-semibold">Open</span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-5 group-hover:translate-x-1 transition-transform motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
          />
        </div>
      </div>
    </UCard>
  </NuxtLink>

  <div
    v-else
    class="flex items-start justify-between gap-3 border border-default rounded-sm px-3 py-3"
  >
    <div class="min-w-0 space-y-1">
      <p
        class="font-medium truncate"
        :class="proposal.status === CatalogProposalStatus.Declined ? 'text-muted' : 'text-highlighted'"
      >
        {{ proposal.title }}
      </p>
      <p class="font-mono text-[10px] uppercase tracking-wider text-muted">
        {{ proposal.supporterCount }} supporter{{ proposal.supporterCount === 1 ? '' : 's' }}
      </p>
      <p
        v-if="proposal.status === CatalogProposalStatus.Declined"
        class="text-xs text-muted"
      >
        Not added to the catalog.
      </p>
      <p
        v-else-if="proposal.status === CatalogProposalStatus.Pending"
        class="text-xs text-muted"
      >
        Waiting for an admin review.
      </p>
    </div>
    <UBadge
      :color="badgeColor"
      variant="subtle"
      size="xs"
      class="font-mono uppercase shrink-0"
    >
      {{ statusLabel }}
    </UBadge>
  </div>
</template>

<script setup lang="ts">
import {
  CatalogProposalStatus,
  type CatalogProposalSummary
} from '@skald-scan/shared'

const props = defineProps<{
  proposal: CatalogProposalSummary
}>()

const fulfilled = computed(() => {
  if (!props.proposal.linkedMangaId) return false
  return props.proposal.status === CatalogProposalStatus.Accepted
    || props.proposal.status === CatalogProposalStatus.Linked
})

const mangaPath = computed(() => `/manga/${props.proposal.linkedMangaId}`)

const displayTitle = computed(() =>
  props.proposal.linkedMangaTitle?.trim() || props.proposal.title
)

const showRequestedAs = computed(() => {
  const catalogTitle = props.proposal.linkedMangaTitle?.trim()
  if (!catalogTitle) return false
  return catalogTitle.toLowerCase() !== props.proposal.title.trim().toLowerCase()
})

const coverUrl = computed(() => {
  if (!props.proposal.linkedMangaId) return null
  return mangaCoverUrl(props.proposal.linkedMangaId, null)
})

const statusLabel = computed(() => {
  switch (props.proposal.status) {
    case CatalogProposalStatus.Pending:
      return 'In review'
    case CatalogProposalStatus.Accepted:
      return 'In catalog'
    case CatalogProposalStatus.Linked:
      return 'Linked'
    case CatalogProposalStatus.Declined:
      return 'Closed'
    default: {
      const _exhaustive: never = props.proposal.status
      return _exhaustive
    }
  }
})

const badgeColor = computed(() => {
  switch (props.proposal.status) {
    case CatalogProposalStatus.Pending:
      return 'warning' as const
    case CatalogProposalStatus.Accepted:
      return 'success' as const
    case CatalogProposalStatus.Linked:
      return 'info' as const
    case CatalogProposalStatus.Declined:
      return 'neutral' as const
    default: {
      const _exhaustive: never = props.proposal.status
      return _exhaustive
    }
  }
})
</script>
