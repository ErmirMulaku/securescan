<script setup lang="ts">
import type { Grade } from '@/api/scans'

defineProps<{ grade: Grade; score?: number; size?: 'small' | 'large' }>()
</script>

<template>
  <!-- The letter is real text, so screen readers read "Grade B" without guessing from colour -->
  <span :class="['grade-badge', `grade-${grade.toLowerCase()}`, size ?? 'small']">
    <span class="visually-hidden">Grade </span>{{ grade }}
    <span v-if="score !== undefined" class="score">{{ score }}/100</span>
  </span>
</template>

<style scoped>
.grade-badge {
  display: inline-flex;
  align-items: baseline;
  gap: 0.5rem;
  font-weight: 700;
  border-radius: 0.5rem;
  padding: 0.125rem 0.5rem;
}

.grade-badge.large {
  font-size: 3rem;
  padding: 0.25rem 1rem;
  border-radius: 0.75rem;
}

.score {
  font-size: 1rem;
  font-weight: 600;
}

.grade-a,
.grade-b {
  background: var(--ok-soft);
  color: var(--ok);
}

.grade-c,
.grade-d {
  background: var(--warn-soft);
  color: var(--warn);
}

.grade-f {
  background: var(--danger-soft);
  color: var(--danger);
}
</style>
