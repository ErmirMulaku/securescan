<script setup lang="ts">
import { ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { httpStatus } from '@/api/errors'
import { type CheckStatus, getScan, type Scan } from '@/api/scans'
import GradeBadge from '@/components/GradeBadge.vue'
import { formatDate } from '@/utils/formatDate'

const route = useRoute()

const scan = ref<Scan | null>(null)
const state = ref<'loading' | 'ready' | 'not-found' | 'error'>('loading')

// Status in words as well as colour, so it does not depend on seeing colour
const statusLabels: Record<CheckStatus, string> = {
  pass: 'Pass',
  warn: 'Weak',
  fail: 'Fail',
}

async function load(id: string): Promise<void> {
  state.value = 'loading'
  try {
    scan.value = await getScan(id)
    state.value = 'ready'
  } catch (failure) {
    // Someone else's scan and a scan that does not exist look the same: the API answers 404 to both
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
  <p v-if="state === 'loading'" role="status">Loading scan…</p>

  <template v-else-if="state === 'ready' && scan">
    <h1>Scan result</h1>
    <!-- Every value from the scanned site is shown with {{ }}: Vue escapes it, so it stays text -->
    <p class="url">{{ scan.finalUrl }}</p>
    <p v-if="scan.finalUrl !== scan.url" class="meta">Entered as {{ scan.url }}</p>
    <p class="meta">Scanned {{ formatDate(scan.createdAt) }}</p>
    <p><GradeBadge :grade="scan.grade" :score="scan.score" size="large" /></p>

    <h2>Checks</h2>
    <ul class="cards">
      <li v-for="check in scan.results" :key="check.id" :class="['card', check.status]">
        <div class="card-head">
          <h3>{{ check.label }}</h3>
          <span :class="['badge', check.status]">{{ statusLabels[check.status] }}</span>
          <span class="points">
            {{
              check.maxPoints > 0
                ? `${check.points}/${check.maxPoints}`
                : check.points < 0
                  ? check.points
                  : ''
            }}
          </span>
        </div>
        <p class="value">
          <code v-if="check.value !== null">{{ check.value }}</code>
          <span v-else class="meta">Not sent</span>
        </p>
        <p>{{ check.explanation }}</p>
        <p v-if="check.fixTip" class="tip"><strong>Fix:</strong> {{ check.fixTip }}</p>
      </li>
    </ul>
  </template>

  <template v-else-if="state === 'not-found'">
    <h1>Scan not found</h1>
    <p><RouterLink to="/">Back to the dashboard</RouterLink></p>
  </template>

  <template v-else>
    <h1>Could not load the scan</h1>
    <p role="alert">Check your connection and reload the page.</p>
  </template>
</template>

<style scoped>
.url {
  font-size: 1.125rem;
  overflow-wrap: anywhere;
}

.meta {
  color: var(--muted);
  overflow-wrap: anywhere;
}

.cards {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}

.card {
  padding: 1rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-left-width: 4px;
  border-radius: 0.5rem;
}

.card.pass {
  border-left-color: var(--ok);
}

.card.warn {
  border-left-color: var(--warn);
}

.card.fail {
  border-left-color: var(--danger);
}

.card p {
  margin: 0.5rem 0 0;
}

.card-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.card-head h3 {
  margin: 0;
  font-size: 1rem;
}

.points {
  margin-left: auto;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.value code {
  overflow-wrap: anywhere;
}

.tip {
  color: var(--muted);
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
