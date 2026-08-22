<template>
  <div class="flex items-center justify-between gap-4 py-3">
    <!-- Left section: source info -->
    <div class="min-w-0 flex-1 space-y-1">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="text-sm font-semibold">{{ sourceName }}</span>
        <UBadge
          v-if="kind === 'metadata'"
          color="info"
          variant="subtle"
          size="xs"
        >
          Metadata
        </UBadge>
        <UBadge
          v-if="identityTrusted"
          color="primary"
          variant="outline"
          size="xs"
        >
          Identity trusted
        </UBadge>
        <UBadge
          v-if="syncPriority !== null"
          color="primary"
          variant="subtle"
          size="xs"
        >
          #{{ syncPriority + 1 }}
        </UBadge>
        <UBadge
          v-if="!autoSyncEnabled"
          color="neutral"
          variant="outline"
          size="xs"
        >
          Auto-sync off
        </UBadge>
        <AdminSyncStatusBadge :status="syncStatus" />
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
        <span
          v-if="remoteChapterCount !== null"
          class="tabular-nums"
        >
          {{ remoteChapterCount }} chapters
        </span>
        <span v-if="languages && languages.length > 0">
          {{ languages.map(l => l.toUpperCase()).join(', ') }}
          <span
            v-if="languagesOverride && defaultLanguages.length > 0"
            class="text-toned"
          >
            (defaults: {{ defaultLanguages.map(l => l.toUpperCase()).join(', ') }})
          </span>
        </span>
        <span
          v-if="lastMetadataRefreshAt"
          class="tabular-nums"
        >
          Metadata: {{ formatDate(lastMetadataRefreshAt) }}
        </span>
        <span
          v-if="lastSyncedAt"
          class="tabular-nums"
        >
          Last: {{ formatDate(lastSyncedAt) }}
        </span>
        <a
          v-if="sourceUrl"
          :href="sourceUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="text-primary hover:underline inline-flex items-center gap-0.5"
        >
          <UIcon
            name="i-lucide-external-link"
            class="size-3"
          />
          Source
        </a>
      </div>
      <p
        v-if="lastError"
        class="text-xs text-error"
      >
        {{ lastError }}
      </p>
    </div>

    <!-- Right section: actions -->
    <div class="flex items-center gap-2 shrink-0">
      <div
        v-if="syncPriority !== null"
        class="flex items-center gap-1"
      >
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-chevron-up"
          :disabled="syncPriority === 0"
          @click="emit('moveUp')"
        />
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-chevron-down"
          @click="emit('moveDown')"
        />
      </div>
      <UButton
        size="xs"
        variant="outline"
        color="neutral"
        icon="i-lucide-refresh-cw"
        :loading="syncing"
        :disabled="syncing"
        @click="emit('sync')"
      >
        Sync
      </UButton>
      <UDropdownMenu :items="menuItems">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-more-vertical"
        />
      </UDropdownMenu>
    </div>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  sourceName: string
  sourceId: string
  kind?: 'content' | 'metadata'
  identityTrusted?: boolean
  defaultLanguages?: string[]
  languagesOverride?: boolean
  sourceUrl: string | null
  syncPriority: number | null
  autoSyncEnabled: boolean
  syncStatus: 'idle' | 'syncing' | 'error'
  lastSyncedAt: number | null
  lastError: string | null
  remoteChapterCount: number | null
  languages: string[] | null
  lastMetadataRefreshAt?: number | null
  syncing: boolean
}>(), {
  kind: 'content',
  identityTrusted: false,
  defaultLanguages: () => [],
  languagesOverride: false,
  lastMetadataRefreshAt: null
})

const emit = defineEmits<{
  sync: []
  moveUp: []
  moveDown: []
  enableSync: []
  toggleAutoSync: [enabled: boolean]
}>()

const menuItems = computed(() => {
  const items: Array<{ label: string, icon: string, onSelect: () => void }> = []
  if (props.syncPriority === null) {
    items.push({
      label: 'Enable sync',
      icon: 'i-lucide-star',
      onSelect: () => emit('enableSync')
    })
  }
  items.push({
    label: props.autoSyncEnabled ? 'Disable auto-sync' : 'Enable auto-sync',
    icon: props.autoSyncEnabled ? 'i-lucide-pause' : 'i-lucide-play',
    onSelect: () => emit('toggleAutoSync', !props.autoSyncEnabled)
  })
  return items
})

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}
</script>
