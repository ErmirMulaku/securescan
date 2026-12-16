<script setup lang="ts">
import { useRouter } from 'vue-router'
import ScanForm from '@/components/ScanForm.vue'

const router = useRouter()

// TODO later phase: send the URL to the API. For now, open an example result.
async function startScan(): Promise<void> {
  await router.push({ name: 'scan-result', params: { id: 'demo-1' } })
}
</script>

<template>
  <h1>New scan</h1>
  <p>Enter a website address. SecureScan checks which security headers it sends.</p>
  <ScanForm @submit="startScan" />
</template>
