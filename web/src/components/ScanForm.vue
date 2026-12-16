<script setup lang="ts">
import { computed, ref, useId } from 'vue'

const MAX_URL_LENGTH = 2048

const props = defineProps<{ busy?: boolean }>()
const emit = defineEmits<{ submit: [url: string] }>()

const url = ref('')
const touched = ref(false)
const submitted = ref(false)
// Unique ids, so the label and error stay linked even if the form appears twice on a page
const inputId = useId()
const errorId = `${inputId}-error`

// Comfort only: the API checks the URL again (and much more, e.g. private IPs) before scanning
const error = computed<string | null>(() => {
  const value = url.value.trim()
  if (value === '') return 'Enter a URL to scan.'
  // Checked before parsing, so a huge string is refused without any more work
  if (value.length > MAX_URL_LENGTH)
    return `The URL is too long (at most ${MAX_URL_LENGTH} characters).`

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return 'Enter a full URL, like https://example.com.'
  }
  // An allow-list, not a block-list: javascript:, data:, file:, ftp: and anything new are all refused
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'Only http:// and https:// URLs can be scanned.'
  }
  if (parsed.hostname === '') return 'Enter a full URL, like https://example.com.'
  return null
})

// Don't shout at an empty field before the user has done anything
const showError = computed(
  () => error.value !== null && (submitted.value || (touched.value && url.value.trim() !== '')),
)

function onSubmit(): void {
  // A second click while a scan runs would start a second scan
  if (props.busy) return
  submitted.value = true
  if (error.value !== null) return
  emit('submit', url.value.trim())
}
</script>

<template>
  <form class="scan-form" novalidate :aria-busy="busy" @submit.prevent="onSubmit">
    <label :for="inputId">Website URL</label>
    <div class="row">
      <input
        :id="inputId"
        v-model="url"
        type="url"
        inputmode="url"
        autocomplete="url"
        placeholder="https://example.com"
        :aria-invalid="showError"
        :aria-describedby="showError ? errorId : undefined"
        @blur="touched = true"
      />
      <button type="submit" class="button primary" :disabled="busy">
        {{ busy ? 'Scanning…' : 'Scan' }}
      </button>
    </div>
    <p v-if="showError" :id="errorId" class="field-error" role="alert">{{ error }}</p>
  </form>
</template>

<style scoped>
.scan-form {
  display: grid;
  gap: 0.5rem;
  max-width: 40rem;
}

.row {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.row input {
  flex: 1 1 16rem;
}
</style>
