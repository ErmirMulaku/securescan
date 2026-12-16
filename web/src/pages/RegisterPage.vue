<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { httpStatus } from '@/api/errors'
import { useAuthStore } from '@/stores/auth'

const MIN_PASSWORD_LENGTH = 12

const auth = useAuthStore()
const router = useRouter()

const email = ref('')
const password = ref('')
const error = ref<string | null>(null)
const submitting = ref(false)

const passwordTooShort = computed(() => password.value.length < MIN_PASSWORD_LENGTH)

function messageFor(status: number | undefined): string {
  if (status === 400)
    return `Enter a valid email and a password of at least ${MIN_PASSWORD_LENGTH} characters.`
  // Kept vague: the details of why an email cannot be used are not shown
  if (status === 409) return 'This email cannot be used. Try signing in instead.'
  if (status === 429) return 'Too many accounts created from your network. Try again later.'
  return 'Could not create the account. Check your connection and try again.'
}

async function onSubmit(): Promise<void> {
  // Comfort only: the API checks the same rules again
  if (email.value.trim() === '' || passwordTooShort.value) {
    error.value = messageFor(400)
    return
  }
  error.value = null
  submitting.value = true
  try {
    await auth.register(email.value, password.value)
  } catch (failure) {
    error.value = messageFor(httpStatus(failure))
    return
  } finally {
    submitting.value = false
    password.value = ''
  }
  await router.replace('/')
}
</script>

<template>
  <h1>Create account</h1>

  <form class="form" novalidate @submit.prevent="onSubmit">
    <label for="register-email">Email</label>
    <input
      id="register-email"
      v-model="email"
      type="email"
      autocomplete="email"
      :aria-invalid="error !== null"
      :aria-describedby="error ? 'register-error' : undefined"
    />

    <label for="register-password">Password</label>
    <input
      id="register-password"
      v-model="password"
      type="password"
      autocomplete="new-password"
      aria-describedby="register-password-hint"
    />
    <p id="register-password-hint" class="hint">At least {{ MIN_PASSWORD_LENGTH }} characters.</p>

    <p v-if="error" id="register-error" class="field-error" role="alert">{{ error }}</p>

    <button type="submit" class="button primary" :disabled="submitting">
      {{ submitting ? 'Creating account…' : 'Create account' }}
    </button>
  </form>

  <p class="switch">Already have an account? <RouterLink to="/login">Sign in</RouterLink></p>
</template>

<style scoped>
.form {
  display: grid;
  gap: 0.5rem;
}

.form button {
  margin-top: 0.75rem;
}

.hint {
  margin: 0;
  font-size: 0.875rem;
  color: var(--muted);
}

.switch {
  margin-bottom: 0;
}
</style>
