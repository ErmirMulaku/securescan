<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { listScans, type ScanSummary } from '@/api/scans'
import GradeBadge from '@/components/GradeBadge.vue'
import { useAuthStore } from '@/stores/auth'
import { formatDate } from '@/utils/formatDate'

const PAGE_SIZE = 10

const auth = useAuthStore()
const scans = ref<ScanSummary[]>([])
const total = ref(0)
const page = ref(0)
const state = ref<'loading' | 'ready' | 'error'>('loading')
const loadingMore = ref(false)

async function loadPage(next: number): Promise<void> {
  const result = await listScans(next, PAGE_SIZE)
  scans.value = next === 1 ? result.items : [...scans.value, ...result.items]
  total.value = result.total
  page.value = next
}

onMounted(async () => {
  try {
    await loadPage(1)
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
})

async function loadMore(): Promise<void> {
  loadingMore.value = true
  try {
    await loadPage(page.value + 1)
  } finally {
    loadingMore.value = false
  }
}
</script>

<template>
  <h1>Dashboard</h1>
  <p>
    Welcome, <strong>{{ auth.user?.email }}</strong>.
  </p>
  <p><RouterLink to="/scans/new" class="button primary">New scan</RouterLink></p>

  <h2>Recent scans</h2>
  <p v-if="state === 'loading'" role="status">Loading scans…</p>
  <p v-else-if="state === 'error'" role="alert">
    Could not load your scans. Reload the page to try again.
  </p>
  <p v-else-if="scans.length === 0">
    No scans yet. Run your first one with <strong>New scan</strong>.
  </p>

  <template v-else>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Website</th>
            <th scope="col">Grade</th>
            <th scope="col">Scanned</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="scan in scans" :key="scan.id">
            <td>
              <RouterLink :to="{ name: 'scan-result', params: { id: scan.id } }">{{
                scan.url
              }}</RouterLink>
            </td>
            <td><GradeBadge :grade="scan.grade" /></td>
            <td>{{ formatDate(scan.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="scans.length < total">
      <button type="button" class="button" :disabled="loadingMore" @click="loadMore">
        {{ loadingMore ? 'Loading…' : 'Show older scans' }}
      </button>
    </p>
  </template>
</template>
