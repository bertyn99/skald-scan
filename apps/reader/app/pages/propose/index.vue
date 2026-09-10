<template>
  <UContainer class="py-4 md:py-8 space-y-6 md:space-y-8 max-w-2xl">
    <ReaderPageHeader
      overline="Catalog"
      title="Propose a title"
      description="Ask the archive to host a manga that is not in the catalog yet."
    />

    <UEmpty
      v-if="showGuestCta"
      icon="i-lucide-plus"
      title="Sign in to propose a title"
      description="Members can request new manga. Browse stays open for everyone."
      :actions="[
        { label: 'Sign In', icon: 'i-lucide-log-in', to: signInTo },
        { label: 'Browse catalog', icon: 'i-lucide-compass', color: 'neutral', variant: 'outline', to: '/browse' }
      ]"
    />

    <template v-else-if="loggedIn">
      <UCard
        variant="subtle"
        :ui="{ body: 'space-y-4' }"
      >
        <UFormField
          label="Title"
          required
        >
          <UInput
            v-model="title"
            placeholder="Exact title if you know it"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Note"
          hint="Optional. Do not paste a source URL we should fetch."
        >
          <UTextarea
            v-model="note"
            placeholder="Language, author, or why it is missing"
            :rows="3"
            autoresize
            class="w-full"
          />
        </UFormField>
        <UButton
          color="primary"
          :loading="submitting"
          :disabled="!title.trim()"
          class="font-mono uppercase tracking-wider"
          @click="onSubmit"
        >
          Send proposal
        </UButton>
      </UCard>

      <UAlert
        v-if="catalogMatches.length > 0"
        color="warning"
        variant="subtle"
        icon="i-lucide-search"
        title="This may already be in the catalog"
        description="Check these titles before waiting on a new Import."
      >
        <ul class="mt-2 space-y-1 text-sm">
          <li
            v-for="match in catalogMatches"
            :key="match.id"
          >
            <NuxtLink
              :to="`/manga/${match.id}`"
              class="text-primary hover:underline"
            >
              {{ match.title }}
            </NuxtLink>
          </li>
        </ul>
      </UAlert>

      <section class="space-y-3">
        <div class="flex items-end justify-between gap-3">
          <h2 class="font-display font-semibold text-highlighted">
            Your proposals
          </h2>
          <p
            v-if="fulfilledCount > 0"
            class="font-mono text-[10px] uppercase tracking-wider text-success"
          >
            {{ fulfilledCount }} in catalog
          </p>
        </div>
        <div
          v-if="listPending"
          class="space-y-2"
        >
          <USkeleton
            v-for="i in 3"
            :key="i"
            class="h-16 rounded-sm"
          />
        </div>
        <UEmpty
          v-else-if="proposals.length === 0"
          icon="i-lucide-inbox"
          title="None yet"
          description="Sent proposals appear here until an admin reviews them."
          variant="subtle"
        />
        <ul
          v-else
          class="space-y-2"
        >
          <li
            v-for="item in proposals"
            :key="item.id"
          >
            <ReaderProposalRow :proposal="item" />
          </li>
        </ul>
      </section>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import {
  CatalogProposalStatus,
  type CatalogMatchHint,
  type CatalogProposalSummary
} from '@skald-scan/shared'

definePageMeta({ memberAccess: 'requireMember' })

useSeoMeta({
  title: 'Propose a title',
  description: 'Request a manga that is missing from the Skald Scan catalog.',
  robots: 'noindex, nofollow'
})

const route = useRoute()
const toast = useToast()
const { loggedIn, ready } = useUserSession()
const { isMember } = useMemberAccess()
const inbox = useCatalogInbox()

const showGuestCta = computed(() => !loggedIn.value && (ready.value || !isMember.value))
const signInTo = computed(() =>
  `/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`
)

const title = ref(typeof route.query.q === 'string' ? route.query.q : '')
const note = ref('')
const submitting = ref(false)
const catalogMatches = ref<CatalogMatchHint[]>([])
const proposals = ref<CatalogProposalSummary[]>([])
const listPending = ref(false)

watch(() => route.query.q, (q) => {
  if (typeof q === 'string' && q.trim()) {
    title.value = q
  }
})

const fulfilledCount = computed(() =>
  proposals.value.filter((item) => {
    if (!item.linkedMangaId) return false
    return item.status === CatalogProposalStatus.Accepted
      || item.status === CatalogProposalStatus.Linked
  }).length
)

async function loadMine() {
  if (!loggedIn.value) return
  listPending.value = true
  try {
    const data = await inbox.listMyProposals()
    proposals.value = data.proposals
  } catch {
    proposals.value = []
  } finally {
    listPending.value = false
  }
}

async function onSubmit() {
  const nextTitle = title.value.trim()
  if (!nextTitle || submitting.value) return
  submitting.value = true
  try {
    const result = await inbox.submitProposal({
      title: nextTitle,
      note: note.value.trim() || undefined
    })
    catalogMatches.value = result.catalogMatches
    toast.add({
      title: result.joined ? 'Added your support' : 'Proposal sent',
      description: result.joined
        ? 'Someone already asked for this title. You are counted on that ticket.'
        : 'An admin will review it before anything is imported.',
      color: 'success'
    })
    note.value = ''
    await loadMine()
  } catch {
    toast.add({
      title: 'Could not send proposal',
      description: 'Try again in a moment, or shorten the title.',
      color: 'error'
    })
  } finally {
    submitting.value = false
  }
}

watch(loggedIn, (ok) => {
  if (ok) loadMine()
}, { immediate: true })
</script>
