<template>
  <UCard variant="subtle">
    <template #header>
      <h2 class="font-semibold">
        Popularity
      </h2>
    </template>

    <div
      v-if="pending"
      class="text-sm text-muted"
    >
      Loading…
    </div>

    <form
      v-else
      class="space-y-4"
      @submit.prevent="save"
    >
      <UFormField label="Hide from Popular">
        <USwitch v-model="form.popularityHidden" />
      </UFormField>

      <UFormField label="Boost factor (1–10)">
        <UInput
          v-model.number="form.boostFactor"
          type="number"
          min="1"
          max="10"
          step="0.1"
        />
      </UFormField>

      <UFormField label="Boost until (epoch ms)">
        <UInput
          v-model.number="form.boostUntil"
          type="number"
        />
      </UFormField>

      <UFormField label="Seed override (0–1)">
        <UInput
          v-model.number="form.sourceSeedOverride"
          type="number"
          min="0"
          max="1"
          step="0.01"
        />
      </UFormField>

      <div
        v-if="snapshot"
        class="text-xs text-muted space-y-1 font-mono"
      >
        <div>likes: {{ snapshot.likeCount }} · library: {{ snapshot.libraryCount }}</div>
        <div>popularity: {{ snapshot.popularityScore }} · trending: {{ snapshot.trendingScore }}</div>
      </div>

      <div class="flex gap-2">
        <UButton
          type="submit"
          :loading="saving"
        >
          Save
        </UButton>
        <UButton
          variant="outline"
          color="neutral"
          :loading="recomputing"
          @click="recompute"
        >
          Recompute
        </UButton>
      </div>
    </form>
  </UCard>
</template>

<script setup lang="ts">
const props = defineProps<{ mangaId: string }>()
const toast = useToast()

const form = reactive({
  popularityHidden: false,
  boostFactor: 1,
  boostUntil: null as number | null,
  sourceSeedOverride: null as number | null
})

const snapshot = ref<Record<string, unknown> | null>(null)
const pending = ref(true)
const saving = ref(false)
const recomputing = ref(false)

async function load() {
  pending.value = true
  try {
    snapshot.value = await $fetch(`/api/manga/${props.mangaId}/popularity`)
    form.popularityHidden = Boolean(snapshot.value?.popularityHidden)
    form.boostFactor = Number(snapshot.value?.boostFactor ?? 1)
    form.boostUntil = snapshot.value?.boostUntilMs as number | null
    form.sourceSeedOverride = snapshot.value?.sourceSeedOverride as number | null
  } finally {
    pending.value = false
  }
}

async function save() {
  saving.value = true
  try {
    snapshot.value = await $fetch(`/api/manga/${props.mangaId}/popularity`, {
      method: 'PUT',
      body: {
        popularityHidden: form.popularityHidden,
        boostFactor: form.boostFactor,
        boostUntil: form.boostUntil,
        sourceSeedOverride: form.sourceSeedOverride
      }
    })
    toast.add({ title: 'Popularity updated', color: 'success' })
  } catch {
    toast.add({ title: 'Failed to update popularity', color: 'error' })
  } finally {
    saving.value = false
  }
}

async function recompute() {
  recomputing.value = true
  try {
    await $fetch(`/api/admin/popularity/recompute`, {
      method: 'POST',
      body: { mangaIds: [props.mangaId] }
    })
    await load()
    toast.add({ title: 'Recomputed', color: 'success' })
  } finally {
    recomputing.value = false
  }
}

onMounted(load)
</script>
