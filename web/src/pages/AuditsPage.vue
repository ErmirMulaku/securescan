<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { isAxiosError } from 'axios'
import { type AuditListItem, listAudits, MAX_UPLOAD_BYTES, uploadAudit } from '@/api/audits'
import { httpStatus } from '@/api/errors'
import { useAuthStore } from '@/stores/auth'
import { formatDate } from '@/utils/formatDate'

const PAGE_SIZE = 10

const router = useRouter()
const auth = useAuthStore()
const fileInput = useTemplateRef<HTMLInputElement>('file-input')

const file = ref<File | null>(null)
const error = ref<string | null>(null)
const uploading = ref(false)

const reports = ref<AuditListItem[]>([])
const total = ref(0)
const page = ref(0)
const listState = ref<'loading' | 'ready' | 'error'>('loading')

// Comfort only: catches the obvious mistakes before a wasted upload. The API checks size, JSON
// and shape again, because anyone can skip this page and send any file straight to the API.
function checkFile(picked: File): string | null {
  if (!picked.name.toLowerCase().endsWith('.json')) return 'Choose a .json file.'
  if (picked.size === 0) return 'This file is empty.'
  if (picked.size > MAX_UPLOAD_BYTES) return 'This file is larger than 1 MB.'
  return null
}

function onFileChange(event: Event): void {
  const picked = (event.target as HTMLInputElement).files?.[0] ?? null
  file.value = null
  error.value = picked ? checkFile(picked) : null
  if (picked && !error.value) file.value = picked
}

function messageFor(failure: unknown): string {
  const status = httpStatus(failure)
  // The API's 400 messages are fixed sentences ("The file is not valid JSON", …), safe to show
  if (status === 400 && isAxiosError(failure)) {
    const message: unknown = (failure.response?.data as { message?: unknown } | undefined)?.message
    if (typeof message === 'string') return `${message}.`
  }
  if (status === 413) return 'This file is larger than 1 MB.'
  if (status === 429) return 'You can upload 5 reports a minute. Wait a moment and try again.'
  return 'The upload failed. Check your connection and try again.'
}

async function onSubmit(): Promise<void> {
  if (!file.value) {
    error.value ??= 'Choose a file first.'
    return
  }
  uploading.value = true
  error.value = null
  try {
    const report = await uploadAudit(file.value)
    await router.push({ name: 'audit-report', params: { id: report.id } })
  } catch (failure) {
    error.value = messageFor(failure)
    // Clear the picker, so the same file can be chosen again after fixing it
    if (fileInput.value) fileInput.value.value = ''
    file.value = null
  } finally {
    uploading.value = false
  }
}

async function loadPage(next: number): Promise<void> {
  const result = await listAudits(next, PAGE_SIZE)
  reports.value = next === 1 ? result.items : [...reports.value, ...result.items]
  total.value = result.total
  page.value = next
}

onMounted(async () => {
  try {
    await loadPage(1)
    listState.value = 'ready'
  } catch {
    listState.value = 'error'
  }
})
</script>

<template>
  <h1>npm audits</h1>
  <p>
    Run <code>npm audit --json &gt; audit.json</code> in your project, then upload the file to see
    its vulnerabilities by severity. Only a summary is saved, never the file itself.
  </p>

  <!-- Hidden for the demo viewer for comfort; the API refuses viewer uploads anyway (403) -->
  <p v-if="auth.user?.role === 'VIEWER'" class="note viewer-note">
    The demo account can look at reports but not upload them. Create your own account to upload.
  </p>
  <form v-else class="upload" novalidate :aria-busy="uploading" @submit.prevent="onSubmit">
    <label for="audit-file">Audit report (.json, at most 1 MB)</label>
    <input
      id="audit-file"
      ref="file-input"
      type="file"
      accept=".json,application/json"
      :aria-invalid="error !== null"
      :aria-describedby="error ? 'audit-error' : undefined"
      @change="onFileChange"
    />
    <p v-if="error" id="audit-error" class="field-error" role="alert">{{ error }}</p>
    <p>
      <button type="submit" class="button primary" :disabled="uploading || !file">
        {{ uploading ? 'Uploading…' : 'Upload' }}
      </button>
    </p>
  </form>

  <h2>Past reports</h2>
  <p v-if="listState === 'loading'" role="status">Loading reports…</p>
  <p v-else-if="listState === 'error'" role="alert">
    Could not load your reports. Reload the page to try again.
  </p>
  <p v-else-if="reports.length === 0">No reports yet.</p>
  <template v-else>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">File</th>
            <th scope="col">Critical</th>
            <th scope="col">High</th>
            <th scope="col">Total</th>
            <th scope="col">Uploaded</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="report in reports" :key="report.id">
            <td>
              <RouterLink :to="{ name: 'audit-report', params: { id: report.id } }">{{
                report.fileName
              }}</RouterLink>
            </td>
            <td>{{ report.counts.critical }}</td>
            <td>{{ report.counts.high }}</td>
            <td>{{ report.counts.total }}</td>
            <td>{{ formatDate(report.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="reports.length < total">
      <button type="button" class="button" @click="loadPage(page + 1)">Show older reports</button>
    </p>
  </template>
</template>

<style scoped>
.viewer-note {
  color: var(--muted);
}

.upload {
  display: grid;
  gap: 0.5rem;
  max-width: 32rem;
  padding: 1rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
}

.upload p {
  margin: 0;
}
</style>
