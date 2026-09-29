<template>
  <ReaderRavenButton
    v-if="loggedIn"
    v-bind="$attrs"
    variant="ghost"
    color="neutral"
    :class="buttonClass"
    icon="i-lucide-download"
    size="sm"
    aria-label="Save chapters offline"
    @click.stop="emit('pick')"
  >
    <span v-if="showLabel">Download</span>
  </ReaderRavenButton>
  <ReaderRavenButton
    v-else
    v-bind="$attrs"
    variant="ghost"
    color="neutral"
    :class="buttonClass"
    icon="i-lucide-download"
    size="sm"
    aria-label="Sign in to save chapters offline"
    :to="signInUrl"
    @click.stop
  >
    <span v-if="showLabel">Download</span>
  </ReaderRavenButton>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  /** Reader fullscreen overlay (white icon on black) */
  onDark?: boolean
  showLabel?: boolean
}>(), {
  onDark: false,
  showLabel: false
})

const emit = defineEmits<{
  pick: []
}>()

const route = useRoute()
const { loggedIn } = useUserSession()

const signInUrl = computed(() =>
  `/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`
)

const buttonClass = computed(() => {
  if (props.onDark) {
    return 'text-white hover:bg-white/10'
  }
  return 'text-default hover:bg-muted ring-1 ring-inset ring-default'
})
</script>
