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
  <p role="status" :class="['api-status', status]">{{ labels[status] }}</p>
</template>

<style scoped>
.api-status {
  margin: 0;
  font-size: 0.875rem;
  color: var(--muted);
}

.api-status.connected {
  color: var(--ok);
}

.api-status.unreachable {
  color: var(--danger);
}
</style>
