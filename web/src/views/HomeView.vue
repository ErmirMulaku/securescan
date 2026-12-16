<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { fetchHealth } from '@/api/health'

type ApiStatus = 'checking' | 'connected' | 'unreachable'

const status = ref<ApiStatus>('checking')

const labels: Record<ApiStatus, string> = {
  checking: 'Checking API…',
  connected: 'API connected',
  unreachable: 'API not reachable',
}

onMounted(async () => {
  try {
    const health = await fetchHealth()
    status.value = health.ok ? 'connected' : 'unreachable'
  } catch {
    // Network error, timeout or a 503 from the API all mean the same thing to the user
    status.value = 'unreachable'
  }
})
</script>

<template>
  <main>
    <h1>SecureScan</h1>
    <p role="status" :class="['status', status]">{{ labels[status] }}</p>
  </main>
</template>

<style scoped>
main {
  max-width: 40rem;
  margin: 4rem auto;
  padding: 0 1rem;
  font-family: system-ui, sans-serif;
}

.status.connected {
  color: #15803d;
}

.status.unreachable {
  color: #b91c1c;
}
</style>
