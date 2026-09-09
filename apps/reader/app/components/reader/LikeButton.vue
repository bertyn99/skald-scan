<script setup lang="ts">
const props = defineProps<{ mangaId: string }>()

const { isLiked, toggleLike } = useEngagement()
const { loggedIn } = useUserSession()
const pending = ref(false)

async function onClick() {
  if (!loggedIn.value) {
    await navigateTo(`/auth/sign-in?redirect=${encodeURIComponent(useRoute().fullPath)}`)
    return
  }
  pending.value = true
  try {
    await toggleLike(props.mangaId)
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <UButton
    :icon="isLiked(mangaId) ? 'i-lucide-heart' : 'i-lucide-heart-off'"
    :color="isLiked(mangaId) ? 'primary' : 'neutral'"
    variant="ghost"
    :loading="pending"
    aria-label="Like"
    @click="onClick"
  />
</template>
