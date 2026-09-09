<template>
  <div class="relative flex-1 flex items-center justify-center py-8 md:py-16 px-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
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
        <UAlert
          v-if="authError"
          color="error"
          variant="outline"
          icon="i-lucide-alert-circle"
          :title="authError"
          class="mb-4"
        />
        <UForm
          ref="form"
          :state="formState"
          :schema="schema"
          class="space-y-4"
          :loading-auto="false"
          :validate-on="['blur', 'change']"
          @submit="submit"
        >
          <UFormField
            label="Email"
            name="email"
            required
          >
            <UInput
              v-model="formState.email"
              type="email"
              autocomplete="email"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Password"
            name="password"
            required
          >
            <UInput
              v-model="formState.password"
              type="password"
              autocomplete="current-password"
              class="w-full"
            />
          </UFormField>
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
        </UForm>
      </UCard>
    </UContainer>
  </div>
</template>

<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'

useSeoMeta({
  title: 'Sign in',
  description: 'Sign in to sync reading progress and your bookshelf on Skald Scan.',
  ogTitle: 'Sign in | Skald Scan',
  robots: 'noindex, nofollow'
})

definePageMeta({ ssr: false })

const route = useRoute()
const toast = useToast()
const { signIn } = useAuthSession()
const form = useTemplateRef('form')

const schema = z.object({
  email: z.string().min(1, 'Email is required').email('Enter a valid email'),
  password: z.string().min(1, 'Password is required')
})

type SignInSchema = z.output<typeof schema>

const formState = reactive<SignInSchema>({
  email: '',
  password: ''
})

const loading = ref(false)
const authError = ref('')

function resolveAuthErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const record = error as { message?: string, code?: string }
    if (record.message) {
      return record.message
    }
    if (record.code === 'INVALID_EMAIL_OR_PASSWORD') {
      return 'Invalid email or password'
    }
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return 'Sign in failed'
}

function setAuthError(message: string) {
  authError.value = message
  form.value?.setErrors([{ name: 'password', message }])
  toast.add({
    title: 'Sign in failed',
    description: message,
    color: 'error',
    icon: 'i-lucide-alert-circle'
  })
}

async function submit(event: FormSubmitEvent<SignInSchema>) {
  loading.value = true
  authError.value = ''
  form.value?.clear('password')

  const { email, password } = event.data

  try {
    const { error } = await signIn(email.trim(), password)
    if (error) {
      setAuthError(error)
      return
    }
    const redirect = safeInternalPath(route.query.redirect, '/library')
    await navigateTo(redirect)
  } catch (err) {
    setAuthError(resolveAuthErrorMessage(err))
  } finally {
    loading.value = false
  }
}
</script>
