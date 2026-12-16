<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { findFakeScan, type HeaderStatus } from '@/fake/scans'
import { formatDate } from '@/utils/formatDate'

const route = useRoute()
const scan = computed(() => findFakeScan(String(route.params.id)))

// Status in words as well as colour, so it does not depend on seeing colour
const statusLabels: Record<HeaderStatus, string> = {
  pass: 'Pass',
  warn: 'Warning',
  fail: 'Missing',
}
</script>

<template>
  <template v-if="scan">
    <h1>Scan result</h1>
    <!-- Every value from the scanned site is shown with {{ }}: Vue escapes it, so it stays text -->
    <p class="url">{{ scan.url }}</p>
    <p class="meta">Scanned {{ formatDate(scan.scannedAt) }}</p>
    <p class="grade">
      Grade <strong>{{ scan.grade }}</strong>
    </p>

    <h2>Headers</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Header</th>
            <th scope="col">Value</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="header in scan.headers" :key="header.name">
            <th scope="row">{{ header.name }}</th>
            <td>
              <code v-if="header.value !== null">{{ header.value }}</code>
              <span v-else class="meta">Not sent</span>
            </td>
            <td>
              <span :class="['badge', header.status]">{{ statusLabels[header.status] }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </template>

  <template v-else>
    <h1>Scan not found</h1>
    <p><RouterLink to="/">Back to the dashboard</RouterLink></p>
  </template>
</template>

<style scoped>
.url {
  font-size: 1.125rem;
  overflow-wrap: anywhere;
}

.meta {
  color: var(--muted);
}

.grade strong {
  font-size: 2.5rem;
  margin-left: 0.5rem;
}

code {
  overflow-wrap: anywhere;
}

.badge {
  padding: 0.125rem 0.5rem;
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 600;
}

.badge.pass {
  background: var(--ok-soft);
  color: var(--ok);
}

.badge.warn {
  background: var(--warn-soft);
  color: var(--warn);
}

.badge.fail {
  background: var(--danger-soft);
  color: var(--danger);
}
</style>
