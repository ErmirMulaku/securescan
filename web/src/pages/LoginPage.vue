<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { safeRedirect } from '@/router/safeRedirect'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const email = ref('')
const password = ref('')
const error = ref<string | null>(null)

async function onSubmit(): Promise<void> {
  if (email.value.trim() === '') {
    error.value = 'Enter your email.'
    return
  }
  error.value = null
  auth.login(email.value)
  // Never trust ?redirect=: it comes from the URL, so anyone can craft it
  await router.replace(safeRedirect(route.query.redirect))
}
</script>

<template>
  <h1>Sign in</h1>
  <p class="note">
    Demo mode, no real login yet. Any password works. An email starting with
    <code>admin</code> signs in as an admin.
  </p>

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
    <input id="login-password" v-model="password" type="password" autocomplete="current-password" />

    <p v-if="error" id="login-error" class="field-error" role="alert">{{ error }}</p>

    <button type="submit" class="button primary">Sign in</button>
  </form>
</template>

<style scoped>
.form {
  display: grid;
  gap: 0.5rem;
}

.form button {
  margin-top: 0.75rem;
}

.note {
  color: var(--muted);
  font-size: 0.875rem;
}
</style>
