<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const open = ref(false)
const menuId = useId()

// Close the menu after any navigation, e.g. clicking a link in the side menu
watch(
  () => route.fullPath,
  () => {
    open.value = false
  },
)

async function signOut(): Promise<void> {
  try {
    await auth.logout()
  } finally {
    // push, not replace: Back then returns to a protected page, and the guard sends it to /login
    await router.push('/login')
  }
}
</script>

<template>
  <div v-if="auth.user" class="user-menu" @keydown.esc="open = false">
    <button
      type="button"
      class="button"
      :aria-expanded="open"
      :aria-controls="menuId"
      @click="open = !open"
    >
      {{ auth.user.email }}
    </button>
    <div v-show="open" :id="menuId" class="panel">
      <p>
        Signed in as <strong>{{ auth.user.email }}</strong>
      </p>
      <p>
        Role: <strong>{{ auth.user.role.toLowerCase() }}</strong>
      </p>
      <button type="button" class="button" @click="signOut">Sign out</button>
    </div>
  </div>
</template>

<style scoped>
.user-menu {
  position: relative;
}

.panel {
  position: absolute;
  right: 0;
  top: calc(100% + 0.25rem);
  z-index: 10;
  min-width: 14rem;
  padding: 0.75rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.12);
}

.panel p {
  margin: 0 0 0.5rem;
  overflow-wrap: anywhere;
}
</style>
