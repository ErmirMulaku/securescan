<script setup lang="ts">
import { computed, ref } from 'vue'
import { type AuditPackage, SEVERITIES } from '@/api/audits'

const props = defineProps<{ packages: AuditPackage[] }>()

type SortKey = 'name' | 'severity' | 'isDirect' | 'fixAvailable'

const columns: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Package' },
  { key: 'severity', label: 'Severity' },
  { key: 'isDirect', label: 'Direct dependency' },
  { key: 'fixAvailable', label: 'Fix available' },
]

const sortKey = ref<SortKey>('severity')
const descending = ref(true)

// critical = 4 … info = 0, so "descending" puts critical first
const severityRank = (pkg: AuditPackage) => SEVERITIES.length - 1 - SEVERITIES.indexOf(pkg.severity)

function compare(a: AuditPackage, b: AuditPackage, key: SortKey): number {
  if (key === 'name') return a.name.localeCompare(b.name)
  if (key === 'severity') return severityRank(a) - severityRank(b)
  return Number(a[key]) - Number(b[key])
}

const sorted = computed(() => {
  const direction = descending.value ? -1 : 1
  // Name as the tie-breaker keeps the order stable and predictable
  return [...props.packages].sort(
    (a, b) => direction * compare(a, b, sortKey.value) || a.name.localeCompare(b.name),
  )
})

function sortBy(key: SortKey): void {
  if (sortKey.value === key) {
    descending.value = !descending.value
  } else {
    sortKey.value = key
    // Names read best A→Z; for the others, "most important first"
    descending.value = key !== 'name'
  }
}

function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
  if (sortKey.value !== key) return 'none'
  return descending.value ? 'descending' : 'ascending'
}
</script>

<template>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <!-- aria-sort tells screen readers which column is sorted, and which way -->
          <th
            v-for="column in columns"
            :key="column.key"
            scope="col"
            :aria-sort="ariaSort(column.key)"
          >
            <button type="button" class="sort" @click="sortBy(column.key)">
              {{ column.label }}
              <span aria-hidden="true">{{
                sortKey === column.key ? (descending ? '▼' : '▲') : ''
              }}</span>
            </button>
          </th>
          <th scope="col">Vulnerable versions</th>
        </tr>
      </thead>
      <tbody>
        <!-- Names and ranges come from the uploaded file: {{ }} keeps them as text -->
        <tr v-for="pkg in sorted" :key="pkg.name">
          <th scope="row">
            <code>{{ pkg.name }}</code>
          </th>
          <td>
            <span :class="['severity', pkg.severity]">{{ pkg.severity }}</span>
          </td>
          <td>{{ pkg.isDirect ? 'Yes' : 'No' }}</td>
          <td>{{ pkg.fixAvailable ? 'Yes' : 'No' }}</td>
          <td>
            <code>{{ pkg.range }}</code>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.sort {
  font: inherit;
  font-weight: 600;
  color: inherit;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
}

tbody th {
  font-weight: 400;
}

.severity {
  padding: 0.125rem 0.5rem;
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 600;
  color: #ffffff;
}

.severity.critical {
  background: var(--sev-critical);
}

.severity.high {
  background: var(--sev-high);
}

.severity.moderate {
  background: var(--sev-moderate);
}

.severity.low {
  background: var(--sev-low);
}

.severity.info {
  background: var(--sev-info);
}
</style>
