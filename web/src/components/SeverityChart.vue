<script setup lang="ts">
import { computed, useId } from 'vue'
import { type AuditCounts, SEVERITIES } from '@/api/audits'

const props = defineProps<{ counts: AuditCounts }>()

// Drawing area in SVG units; the SVG scales to its container width
const CHART_HEIGHT = 120
const BAR_WIDTH = 40
const GAP = 24
const LABEL_SPACE = 20
const WIDTH = SEVERITIES.length * (BAR_WIDTH + GAP) - GAP
const titleId = useId()

const bars = computed(() => {
  const largest = Math.max(...SEVERITIES.map((severity) => props.counts[severity]))
  return SEVERITIES.map((severity, index) => {
    const count = props.counts[severity]
    // The largest bar fills the chart, the others are in proportion. All zero → no bars.
    const height = largest === 0 ? 0 : Math.round((count / largest) * CHART_HEIGHT)
    return {
      severity,
      count,
      height,
      x: index * (BAR_WIDTH + GAP),
      y: LABEL_SPACE + CHART_HEIGHT - height,
    }
  })
})

// Screen readers get the numbers as one sentence instead of guessing from shapes
const summary = computed(() =>
  SEVERITIES.map((severity) => `${props.counts[severity]} ${severity}`).join(', '),
)
</script>

<template>
  <svg
    class="severity-chart"
    :viewBox="`0 0 ${WIDTH} ${LABEL_SPACE + CHART_HEIGHT + LABEL_SPACE}`"
    role="img"
    :aria-labelledby="titleId"
  >
    <title :id="titleId">Vulnerabilities by severity: {{ summary }}</title>
    <g v-for="bar in bars" :key="bar.severity" :class="['bar', bar.severity]">
      <rect :x="bar.x" :y="bar.y" :width="BAR_WIDTH" :height="bar.height" rx="3" />
      <text :x="bar.x + BAR_WIDTH / 2" :y="bar.y - 6" text-anchor="middle" class="count">
        {{ bar.count }}
      </text>
      <text
        :x="bar.x + BAR_WIDTH / 2"
        :y="LABEL_SPACE + CHART_HEIGHT + 15"
        text-anchor="middle"
        class="label"
      >
        {{ bar.severity }}
      </text>
    </g>
  </svg>
</template>

<style scoped>
.severity-chart {
  width: 100%;
  max-width: 24rem;
  height: auto;
  overflow: visible;
}

text {
  fill: var(--text);
  font-size: 11px;
}

.count {
  font-weight: 700;
}

.critical rect {
  fill: var(--sev-critical);
}

.high rect {
  fill: var(--sev-high);
}

.moderate rect {
  fill: var(--sev-moderate);
}

.low rect {
  fill: var(--sev-low);
}

.info rect {
  fill: var(--sev-info);
}
</style>
