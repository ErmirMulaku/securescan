<script setup lang="ts">
import { RouterView } from 'vue-router'
import ApiStatus from '@/components/ApiStatus.vue'
</script>

<template>
  <div class="auth-layout">
    <main id="main" class="card">
      <p class="brand">SecureScan</p>
      <RouterView />
    </main>
    <footer>
      <ApiStatus />
    </footer>
  </div>
</template>

<style scoped>
.auth-layout {
  min-height: 100vh;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 1rem;
  padding: 1rem;
}

.card {
  width: min(26rem, 100%);
  padding: 2rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.75rem;
}

.brand {
  margin: 0 0 1rem;
  font-weight: 700;
  font-size: 1.125rem;
}
</style>
