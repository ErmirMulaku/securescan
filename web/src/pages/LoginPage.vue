<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { httpStatus } from '@/api/errors'
import { safeRedirect } from '@/router/safeRedirect'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const email = ref('')
const password = ref('')
const error = ref<string | null>(null)
const submitting = ref(false)

// Generic on purpose: never say whether the email exists
function messageFor(status: number | undefined): string {
  if (status === 401) return 'Email or password is wrong.'
  if (status === 429) return 'Too many attempts. Wait a minute and try again.'
  if (status === 400) return 'Enter a valid email and your password.'
  return 'Could not sign in. Check your connection and try again.'
}

async function onSubmit(): Promise<void> {
  if (email.value.trim() === '' || password.value === '') {
    error.value = 'Enter your email and password.'
    return
  }
  error.value = null
  submitting.value = true
  try {
    await auth.login(email.value, password.value)
  } catch (failure) {
    error.value = messageFor(httpStatus(failure))
    return
  } finally {
    submitting.value = false
    // The password is not needed any more: do not keep it around in memory
    password.value = ''
  }
  // Never trust ?redirect=: it comes from the URL, so anyone can craft it
  await router.replace(safeRedirect(route.query.redirect))
}
</script>

<template>
  <h1>Sign in</h1>

  <form class="form" novalidate @submit.prevent="onSubmit">
    <label for="login-email">Email</label>
    <input
      id="login-email"
      v-model="email"
      type="email"
      autocomplete="username"
      :aria-invalid="error !== null"
      :aria-describedby="error ? 'login-error' : undefined"
    />

    <label for="login-password">Password</label>
    <input
      id="login-password"
      v-model="password"
      type="password"
      autocomplete="current-password"
      :aria-invalid="error !== null"
      :aria-describedby="error ? 'login-error' : undefined"
    />

    <p v-if="error" id="login-error" class="field-error" role="alert">{{ error }}</p>

    <button type="submit" class="button primary" :disabled="submitting">
      {{ submitting ? 'Signing in…' : 'Sign in' }}
    </button>
  </form>

  <p class="switch">No account yet? <RouterLink to="/register">Create one</RouterLink></p>
</template>

<style scoped>
.form {
  display: grid;
  gap: 0.5rem;
}

.form button {
  margin-top: 0.75rem;
}

.switch {
  margin-bottom: 0;
}
</style>
