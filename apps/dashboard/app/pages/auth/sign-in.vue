<template>
  <div class="relative min-h-[100dvh] flex items-center justify-center px-4 py-16 bg-default overflow-hidden">
    <div
      class="pointer-events-none absolute inset-0 opacity-[0.06] text-toned dot-grid"
      aria-hidden="true"
    />
    <div
      class="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 size-[520px] rounded-full bg-primary/15 blur-[120px]"
      aria-hidden="true"
    />

    <div class="relative w-full max-w-md">
      <div class="mb-8 flex flex-col items-center gap-3 text-center">
        <img
          src="/ember-raven-logo.svg"
          alt="Skald Scan"
          class="size-16 drop-shadow-[0_0_20px_rgba(217,119,6,0.4)]"
          width="64"
          height="64"
        >
        <div>
          <h1 class="font-display text-2xl font-bold tracking-[0.14em] uppercase">
            <span class="text-highlighted">Skald</span>
            <span class="text-gradient-primary"> Scan</span>
          </h1>
          <p class="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] text-toned">
            Ops console sign-in
          </p>
        </div>
      </div>

      <UCard
        variant="subtle"
        class="corners border border-default clip-cut-sm"
        :ui="{
          root: 'bg-elevated/90 backdrop-blur-sm',
          header: 'border-b border-default',
          body: 'space-y-4'
        }"
      >
        <template #header>
          <h2 class="font-display text-lg font-semibold tracking-wide text-highlighted">
            Admin sign in
          </h2>
          <p class="text-sm text-muted mt-1">
            Sign in with an admin account to manage the library.
          </p>
          <p
            v-if="isDev"
            class="mt-2 font-mono text-[10px] text-toned leading-relaxed"
          >
            Dev seed email: {{ seedEmail }} (password from
            <code class="text-primary">SEED_ADMIN_PASSWORD</code> or
            <code class="text-primary">server/seed/credentials.ts</code>)
          </p>
        </template>

        <UForm
          :state="formState"
          :schema="schema"
          class="space-y-4"
          @submit="signIn"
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
          <UAlert
            v-if="errorMessage"
            color="error"
            variant="subtle"
            icon="i-lucide-alert-circle"
            :title="errorMessage"
          />
          <UButton
            type="submit"
            color="primary"
            block
            class="glow-sweep font-display font-bold uppercase tracking-wider"
            :loading="loading"
          >
            Sign in
          </UButton>
        </UForm>
      </UCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'

/** Matches `DEFAULT_SEED_ADMIN.email` in server/seed/credentials.ts (dev hint only). */
const DEV_SEED_ADMIN_EMAIL = 'admin@skald-scan.test'

definePageMeta({ layout: false, middleware: 'guest' })

const route = useRoute()
const authClient = useAuthClient()
const isDev = import.meta.dev
const seedEmail = DEV_SEED_ADMIN_EMAIL

const schema = z.object({
  email: z.string().min(1, 'Email is required').email('Enter a valid email'),
  password: z.string().min(1, 'Password is required')
})

type SignInSchema = z.output<typeof schema>

const formState = reactive<SignInSchema>({
  email: isDev ? DEV_SEED_ADMIN_EMAIL : '',
  password: ''
})

const loading = ref(false)
const errorMessage = ref('')

function resolveAuthErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const record = error as { message?: string; code?: string }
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

async function signIn(event: FormSubmitEvent<SignInSchema>) {
  loading.value = true
  errorMessage.value = ''

  const { email, password } = event.data

  try {
    const result = await authClient.signIn.email({
      email: email.trim(),
      password
    })

    if (result.error) {
      errorMessage.value = resolveAuthErrorMessage(result.error)
      return
    }

    const { data: session, error: sessionError } = await authClient.getSession()

    if (sessionError) {
      errorMessage.value = resolveAuthErrorMessage(sessionError)
      return
    }

    const role = (session?.user as { role?: string } | undefined)?.role

    if (!session?.user) {
      errorMessage.value = 'Sign-in succeeded but no session was saved. Use the same host as BETTER_AUTH_URL (http://localhost:3000) and allow cookies in your browser.'
      return
    }

    if (role !== 'admin') {
      await navigateTo('/auth/forbidden')
      return
    }

    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/admin'
    await navigateTo(redirect)
  } catch (err) {
    errorMessage.value = resolveAuthErrorMessage(err)
  } finally {
    loading.value = false
  }
}
</script>
