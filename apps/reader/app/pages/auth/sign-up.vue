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
          Create account
        </h1>
        <p class="text-sm text-muted">
          Join this archive to save progress and titles.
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
            label="Name"
            name="name"
          >
            <UInput
              v-model="formState.name"
              autocomplete="name"
              class="w-full"
            />
          </UFormField>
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
              autocomplete="new-password"
              class="w-full"
            />
          </UFormField>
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
        </UForm>
      </UCard>
    </UContainer>
  </div>
</template>

<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'

useSeoMeta({
  title: 'Sign up',
  description: 'Create a Skald Scan account to sync reading progress and your bookshelf.',
  ogTitle: 'Sign up | Skald Scan',
  robots: 'noindex, nofollow'
})

definePageMeta({ ssr: false })

const toast = useToast()
const { signUp } = useAuthSession()
const form = useTemplateRef('form')

const schema = z.object({
  name: z.string().optional(),
  email: z.string().min(1, 'Email is required').email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters')
})

type SignUpSchema = z.output<typeof schema>

const formState = reactive<SignUpSchema>({
  name: '',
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
    if (record.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
      return 'An account with this email already exists'
    }
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return 'Sign up failed'
}

function setAuthError(message: string) {
  authError.value = message
  form.value?.setErrors([{ name: 'password', message }])
  toast.add({
    title: 'Sign up failed',
    description: message,
    color: 'error',
    icon: 'i-lucide-alert-circle'
  })
}

async function submit(event: FormSubmitEvent<SignUpSchema>) {
  loading.value = true
  authError.value = ''
  form.value?.clear('password')

  const { email, password, name } = event.data

  try {
    const { error } = await signUp(email.trim(), password, name?.trim() || undefined)
    if (error) {
      setAuthError(error)
      return
    }
    await navigateTo('/library')
  } catch (err) {
    setAuthError(resolveAuthErrorMessage(err))
  } finally {
    loading.value = false
  }
}
</script>
