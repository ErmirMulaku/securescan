<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { httpStatus } from '@/api/errors'
import { createScan, getScanQuota, type ScanQuota } from '@/api/scans'
import ScanForm from '@/components/ScanForm.vue'

const router = useRouter()
const scanning = ref(false)
const error = ref<string | null>(null)
const quota = ref<ScanQuota | null>(null)

async function loadQuota(): Promise<void> {
  try {
    quota.value = await getScanQuota()
  } catch {
    // Only a hint for the viewer; scanning still works (and is still limited by the API)
    quota.value = null
  }
}

onMounted(loadQuota)

function messageFor(status: number | undefined): string {
  if (status === 400) return 'This address is not allowed. Use a public http or https website.'
  if (status === 429) {
    return quota.value?.dailyLimit
      ? 'The demo account has used its scans for today. Try again tomorrow.'
      : 'You can run 10 scans a minute. Wait a moment and try again.'
  }
  if (status === 502) return 'The site could not be reached. Check the address and try again.'
  if (status === 504) return 'The site did not respond in time (5 seconds).'
  return 'The scan failed. Check your connection and try again.'
}

async function startScan(url: string): Promise<void> {
  scanning.value = true
  error.value = null
  try {
    const scan = await createScan(url)
    await router.push({ name: 'scan-result', params: { id: scan.id } })
  } catch (failure) {
    error.value = messageFor(httpStatus(failure))
    await loadQuota()
  } finally {
    scanning.value = false
  }
}
</script>

<template>
  <h1>New scan</h1>
  <p>Enter a website address. SecureScan checks which security headers it sends.</p>
  <p v-if="quota?.dailyLimit" class="quota" role="status">
    Demo account: <strong>{{ quota.remaining }}</strong> of {{ quota.dailyLimit }} scans left today
    (resets at midnight UTC).
  </p>
  <ScanForm :busy="scanning" @submit="startScan" />
  <p v-if="scanning" role="status" class="note">Scanning… this takes up to 5 seconds.</p>
  <p v-if="error" role="alert" class="field-error scan-error">{{ error }}</p>
</template>

<style scoped>
.quota {
  padding: 0.5rem 0.75rem;
  background: var(--accent-soft);
  border-radius: 0.375rem;
}

.note {
  color: var(--muted);
}

.scan-error {
  margin-top: 0.75rem;
}
</style>
