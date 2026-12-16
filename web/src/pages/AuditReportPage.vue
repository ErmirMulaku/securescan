<script setup lang="ts">
import { ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { type AuditReport, getAudit } from '@/api/audits'
import { httpStatus } from '@/api/errors'
import PackageTable from '@/components/PackageTable.vue'
import SeverityChart from '@/components/SeverityChart.vue'
import { formatDate } from '@/utils/formatDate'

const route = useRoute()
const report = ref<AuditReport | null>(null)
const state = ref<'loading' | 'ready' | 'not-found' | 'error'>('loading')

async function load(id: string): Promise<void> {
  state.value = 'loading'
  try {
    report.value = await getAudit(id)
    state.value = 'ready'
  } catch (failure) {
    // Someone else's report and a missing one look the same: 404
    state.value = httpStatus(failure) === 404 ? 'not-found' : 'error'
  }
}

watch(
  () => String(route.params.id),
  (id) => load(id),
  { immediate: true },
)
</script>

<template>
  <p v-if="state === 'loading'" role="status">Loading report…</p>

  <template v-else-if="state === 'ready' && report">
    <h1>Audit report</h1>
    <p class="meta">
      <code>{{ report.fileName }}</code> · uploaded {{ formatDate(report.createdAt) }}
    </p>

    <h2>By severity</h2>
    <p>
      <strong>{{ report.counts.total }}</strong> vulnerable
      {{ report.counts.total === 1 ? 'package' : 'packages' }}.
    </p>
    <SeverityChart :counts="report.counts" />

    <h2>Packages</h2>
    <p v-if="report.packages.length === 0">No vulnerable packages. Nice work.</p>
    <PackageTable v-else :packages="report.packages" />
  </template>

  <template v-else-if="state === 'not-found'">
    <h1>Report not found</h1>
    <p><RouterLink to="/audits">Back to npm audits</RouterLink></p>
  </template>

  <template v-else>
    <h1>Could not load the report</h1>
    <p role="alert">Check your connection and reload the page.</p>
  </template>
</template>

<style scoped>
.meta {
  color: var(--muted);
  overflow-wrap: anywhere;
}
</style>
