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
          Create account
        </h1>
        <p class="text-sm text-muted">
          Join this archive to save progress and titles.
        </p>
      </div>

      <UCard class="clip-cut-sm">
        <form
          class="space-y-4"
          @submit.prevent="submit"
        >
          <UFormField label="Name">
            <UInput
              v-model="name"
              autocomplete="name"
              class="w-full"
            />
          </UFormField>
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
              autocomplete="new-password"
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
            Sign up
          </ReaderRavenButton>
          <p class="text-sm text-center text-muted">
            Already have an account?
            <NuxtLink
              to="/auth/sign-in"
              class="text-primary hover:underline"
            >
              Sign in
            </NuxtLink>
          </p>
        </form>
      </UCard>
    </UContainer>
  </div>
</template>

<script setup lang="ts">
useSeoMeta({
  title: 'Sign up',
  description: 'Create a Skald Scan account to sync reading progress and your bookshelf.',
  ogTitle: 'Sign up | Skald Scan',
  robots: 'noindex, nofollow'
})

const { signUp } = useAuthSession()
const email = ref('')
const password = ref('')
const name = ref('')
const loading = ref(false)
const errorMessage = ref('')

async function submit() {
  loading.value = true
  errorMessage.value = ''
  try {
    await signUp(email.value, password.value, name.value || undefined)
    await navigateTo('/library')
  } catch (err) {
    errorMessage.value = (err as Error).message
  } finally {
    loading.value = false
  }
}
</script>
