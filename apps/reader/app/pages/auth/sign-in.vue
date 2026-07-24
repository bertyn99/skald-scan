<template>
  <div class="relative flex-1 flex items-center justify-center py-16 px-4">
    <div class="absolute inset-0 dot-grid opacity-[0.06] text-primary pointer-events-none" />
    <UContainer class="relative max-w-md w-full">
      <div class="mb-8 text-center space-y-3">
        <img
          src="/ember-raven-logo-v6.svg"
          alt=""
          class="size-14 mx-auto"
          width="56"
          height="56"
        >
        <h1 class="font-display text-2xl font-bold tracking-tight">
          Sign in
        </h1>
        <p class="text-sm text-muted">
          Sync progress and build your shelf.
        </p>
      </div>

      <UCard class="clip-cut-sm">
        <form
          class="space-y-4"
          @submit.prevent="submit"
        >
          <UFormField
            label="Email"
            required
          >
            <UInput
              v-model="email"
              type="email"
              autocomplete="email"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Password"
            required
          >
            <UInput
              v-model="password"
              type="password"
              autocomplete="current-password"
              class="w-full"
            />
          </UFormField>
          <UAlert
            v-if="errorMessage"
            color="error"
            variant="subtle"
            :title="errorMessage"
          />
          <ReaderRavenButton
            type="submit"
            block
            :loading="loading"
            glow
          >
            Sign in
          </ReaderRavenButton>
          <p class="text-sm text-center text-muted">
            No account?
            <NuxtLink
              to="/auth/sign-up"
              class="text-primary hover:underline"
            >
              Sign up
            </NuxtLink>
          </p>
        </form>
      </UCard>
    </UContainer>
  </div>
</template>

<script setup lang="ts">
useSeoMeta({
  title: 'Sign in',
  description: 'Sign in to sync reading progress and your bookshelf on Skald Scan.',
  ogTitle: 'Sign in | Skald Scan',
  robots: 'noindex, nofollow'
})

const { signIn } = useAuthSession()
const route = useRoute()
const email = ref('')
const password = ref('')
const loading = ref(false)
const errorMessage = ref('')

async function submit() {
  loading.value = true
  errorMessage.value = ''
  try {
    await signIn(email.value, password.value)
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/library'
    await navigateTo(redirect)
  } catch (err) {
    errorMessage.value = (err as Error).message
  } finally {
    loading.value = false
  }
}
</script>
