<template>
  <UContainer class="py-4 md:py-8 space-y-6 md:space-y-8 max-w-2xl">
    <ReaderPageHeader
      overline="Member"
      title="Your reports"
      description="Catalog problems on titles you flagged, and bugs in the reader app."
    />

    <UEmpty
      v-if="showGuestCta"
      icon="i-lucide-flag"
      title="Sign in to see your reports"
      description="Members can flag catalog problems and reader bugs."
      :actions="[
        { label: 'Sign In', icon: 'i-lucide-log-in', to: signInTo },
        { label: 'Browse catalog', icon: 'i-lucide-compass', color: 'neutral', variant: 'outline', to: '/browse' }
      ]"
    />

    <template v-else-if="loggedIn">
      <div class="flex flex-wrap gap-2">
        <UButton
          color="primary"
          icon="i-lucide-bug"
          class="font-mono uppercase tracking-wider"
          @click="openReport"
        >
          Report a bug
        </UButton>
        <UButton
          to="/propose"
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          class="font-mono uppercase tracking-wider"
        >
          Propose a title
        </UButton>
      </div>

      <section class="space-y-3">
        <h2 class="font-display font-semibold text-highlighted">
          Catalog
        </h2>
        <div
          v-if="catalogPending"
          class="space-y-2"
        >
          <USkeleton
            v-for="i in 2"
            :key="i"
            class="h-16 rounded-sm"
          />
        </div>
        <UEmpty
          v-else-if="catalogReports.length === 0"
          icon="i-lucide-flag"
          title="No catalog reports"
          description="Use Report a problem on a title or chapter to flag missing pages or bad info."
          variant="subtle"
        />
        <ul
          v-else
          class="space-y-2"
        >
          <li
            v-for="item in catalogReports"
            :key="item.id"
          >
            <NuxtLink
              :to="`/manga/${item.mangaId}`"
              class="flex items-start justify-between gap-3 border border-default rounded-sm px-3 py-3 hover:border-primary/50 transition-colors"
            >
              <div class="min-w-0 space-y-1">
                <p class="font-medium text-highlighted truncate">
                  {{ item.mangaTitle || 'Catalog title' }}
                </p>
                <p class="text-xs text-muted">
                  {{ catalogKindLabel(item.kind) }}
                </p>
                <p
                  v-if="item.note"
                  class="text-xs text-toned line-clamp-2"
                >
                  {{ item.note }}
                </p>
              </div>
              <UBadge
                :color="catalogBadgeColor(item.status)"
                variant="subtle"
                size="xs"
                class="font-mono uppercase shrink-0"
              >
                {{ catalogStatusLabel(item.status) }}
              </UBadge>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section class="space-y-3">
        <h2 class="font-display font-semibold text-highlighted">
          App
        </h2>
        <div
          v-if="appPending"
          class="space-y-2"
        >
          <USkeleton
            v-for="i in 2"
            :key="i"
            class="h-16 rounded-sm"
          />
        </div>
        <UEmpty
          v-else-if="appReports.length === 0"
          icon="i-lucide-bug"
          title="No app reports"
          description="Report layout issues or broken buttons from any page."
          variant="subtle"
        />
        <ul
          v-else
          class="space-y-2"
        >
          <li
            v-for="item in appReports"
            :key="item.id"
            class="flex items-start justify-between gap-3 border border-default rounded-sm px-3 py-3"
          >
            <div class="min-w-0 space-y-1">
              <p class="font-medium text-highlighted">
                {{ appKindLabel(item.kind) }}
              </p>
              <p class="font-mono text-[10px] uppercase tracking-wider text-muted truncate">
                {{ item.pagePath }}
              </p>
              <p class="text-xs text-toned line-clamp-2">
                {{ item.note }}
              </p>
            </div>
            <UBadge
              :color="appBadgeColor(item.status)"
              variant="subtle"
              size="xs"
              class="font-mono uppercase shrink-0"
            >
              {{ appStatusLabel(item.status) }}
            </UBadge>
          </li>
        </ul>
      </section>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import {
  AppReportKind,
  AppReportStatus,
  CatalogReportKind,
  CatalogReportStatus,
  type AppReportSummary,
  type CatalogReportSummary
} from '@skald-scan/shared'

definePageMeta({ memberAccess: 'requireMember' })

useSeoMeta({
  title: 'Your reports',
  description: 'Catalog problems and reader app bugs you have sent.',
  robots: 'noindex, nofollow'
})

const route = useRoute()
const { loggedIn, ready } = useUserSession()
const { isMember } = useMemberAccess()
const inbox = useCatalogInbox()
const { openReport, submittedAt } = useAppBugReport()

const showGuestCta = computed(() => !loggedIn.value && (ready.value || !isMember.value))
const signInTo = computed(() =>
  `/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`
)

const catalogReports = ref<CatalogReportSummary[]>([])
const appReports = ref<AppReportSummary[]>([])
const catalogPending = ref(false)
const appPending = ref(false)

function catalogKindLabel(kind: CatalogReportKind) {
  switch (kind) {
    case CatalogReportKind.UnreadableChapter:
      return 'Chapter not viewable'
    case CatalogReportKind.MissingChapters:
      return 'Missing chapters'
    case CatalogReportKind.BadMetadata:
      return 'Bad or missing info'
    case CatalogReportKind.Other:
      return 'Something else'
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

function catalogStatusLabel(status: CatalogReportStatus) {
  switch (status) {
    case CatalogReportStatus.Pending:
      return 'In review'
    case CatalogReportStatus.Resolved:
      return 'Resolved'
    case CatalogReportStatus.Declined:
      return 'Closed'
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

function catalogBadgeColor(status: CatalogReportStatus) {
  switch (status) {
    case CatalogReportStatus.Pending:
      return 'warning' as const
    case CatalogReportStatus.Resolved:
      return 'success' as const
    case CatalogReportStatus.Declined:
      return 'neutral' as const
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

function appKindLabel(kind: AppReportKind) {
  switch (kind) {
    case AppReportKind.Layout:
      return 'Layout / responsive'
    case AppReportKind.BrokenControl:
      return 'Button or control'
    case AppReportKind.Performance:
      return 'Slow or janky'
    case AppReportKind.Other:
      return 'Something else'
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

function appStatusLabel(status: AppReportStatus) {
  switch (status) {
    case AppReportStatus.Pending:
      return 'In review'
    case AppReportStatus.Resolved:
      return 'Resolved'
    case AppReportStatus.Declined:
      return 'Closed'
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

function appBadgeColor(status: AppReportStatus) {
  switch (status) {
    case AppReportStatus.Pending:
      return 'warning' as const
    case AppReportStatus.Resolved:
      return 'success' as const
    case AppReportStatus.Declined:
      return 'neutral' as const
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

async function loadMine() {
  if (!loggedIn.value) return
  catalogPending.value = true
  appPending.value = true
  try {
    const [catalog, app] = await Promise.all([
      inbox.listMyReports(),
      inbox.listMyAppReports()
    ])
    catalogReports.value = catalog.reports
    appReports.value = app.reports
  } catch {
    catalogReports.value = []
    appReports.value = []
  } finally {
    catalogPending.value = false
    appPending.value = false
  }
}

watch(loggedIn, (ok) => {
  if (ok) loadMine()
}, { immediate: true })

watch(submittedAt, () => {
  if (loggedIn.value) void loadMine()
})
</script>
