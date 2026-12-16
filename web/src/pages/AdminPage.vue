<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { isAxiosError } from 'axios'
import type { Role } from '@/api/auth'
import {
  AUDIT_EVENTS,
  type AdminUser,
  type AuditEvent,
  type AuditLogEntry,
  changeRole,
  listAuditLog,
  listUsers,
} from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { formatDate } from '@/utils/formatDate'

const ROLES: Role[] = ['ADMIN', 'MEMBER', 'VIEWER']

const auth = useAuthStore()

const users = ref<AdminUser[]>([])
const usersState = ref<'loading' | 'ready' | 'error'>('loading')
const roleMessage = ref<{ kind: 'ok' | 'error'; text: string } | null>(null)
const savingUserId = ref<string | null>(null)

const entries = ref<AuditLogEntry[]>([])
const logTotal = ref(0)
const logPage = ref(1)
const eventFilter = ref<AuditEvent | ''>('')
const logState = ref<'loading' | 'ready' | 'error'>('loading')

async function loadUsers(): Promise<void> {
  try {
    users.value = (await listUsers()).items
    usersState.value = 'ready'
  } catch {
    usersState.value = 'error'
  }
}

async function loadLog(page = 1): Promise<void> {
  try {
    const result = await listAuditLog(page, eventFilter.value || null)
    entries.value = page === 1 ? result.items : [...entries.value, ...result.items]
    logTotal.value = result.total
    logPage.value = page
    logState.value = 'ready'
  } catch {
    logState.value = 'error'
  }
}

async function onRoleChange(user: AdminUser, event: Event): Promise<void> {
  const select = event.target as HTMLSelectElement
  const role = select.value as Role
  savingUserId.value = user.id
  roleMessage.value = null
  try {
    const updated = await changeRole(user.id, role)
    user.role = updated.role
    roleMessage.value = {
      kind: 'ok',
      text: `${updated.email} is now ${updated.role.toLowerCase()}.`,
    }
    await loadLog()
  } catch (failure) {
    // Put the dropdown back: the change did not happen
    select.value = user.role
    const message: unknown = isAxiosError(failure)
      ? (failure.response?.data as { message?: unknown } | undefined)?.message
      : undefined
    roleMessage.value = {
      kind: 'error',
      text:
        typeof message === 'string' ? `${message}.` : 'The role could not be changed. Try again.',
    }
  } finally {
    savingUserId.value = null
  }
}

onMounted(async () => {
  await Promise.all([loadUsers(), loadLog()])
})
</script>

<template>
  <h1>Admin</h1>
  <p class="note">
    Only admins see this page. Hiding it from others is just for comfort: every
    <code>/api/admin</code> request is checked by the API's RolesGuard.
  </p>

  <section aria-labelledby="users-heading">
    <h2 id="users-heading">Users</h2>
    <p v-if="usersState === 'loading'" role="status">Loading users…</p>
    <p v-else-if="usersState === 'error'" role="alert">Could not load the users.</p>
    <template v-else>
      <p
        v-if="roleMessage"
        :role="roleMessage.kind === 'error' ? 'alert' : 'status'"
        :class="roleMessage.kind === 'error' ? 'field-error' : 'ok'"
      >
        {{ roleMessage.text }}
      </p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
              <th scope="col">Joined</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="user in users" :key="user.id">
              <th scope="row">{{ user.email }}</th>
              <td>
                <label :for="`role-${user.id}`" class="visually-hidden"
                  >Role of {{ user.email }}</label
                >
                <!-- Your own row is locked here for comfort; the API refuses it anyway (400) -->
                <select
                  :id="`role-${user.id}`"
                  :value="user.role"
                  :disabled="user.id === auth.user?.id || savingUserId === user.id"
                  @change="onRoleChange(user, $event)"
                >
                  <option v-for="role in ROLES" :key="role" :value="role">
                    {{ role.toLowerCase() }}
                  </option>
                </select>
                <span v-if="user.id === auth.user?.id" class="note"> (you)</span>
              </td>
              <td>{{ formatDate(user.createdAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>

  <section aria-labelledby="log-heading">
    <h2 id="log-heading">Audit log</h2>
    <p>
      <label for="event-filter">Show </label>
      <select id="event-filter" v-model="eventFilter" @change="loadLog()">
        <option value="">all events</option>
        <option v-for="event in AUDIT_EVENTS" :key="event" :value="event">{{ event }}</option>
      </select>
    </p>
    <p v-if="logState === 'loading'" role="status">Loading the audit log…</p>
    <p v-else-if="logState === 'error'" role="alert">Could not load the audit log.</p>
    <p v-else-if="entries.length === 0">No entries.</p>
    <template v-else>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Event</th>
              <th scope="col">Who</th>
              <th scope="col">IP</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in entries" :key="entry.id">
              <td class="nowrap">{{ formatDate(entry.at) }}</td>
              <td class="nowrap">
                <code>{{ entry.event }}</code>
              </td>
              <td>{{ entry.actorEmail ?? '—' }}</td>
              <td class="nowrap">{{ entry.ip ?? '—' }}</td>
              <!-- Emails, URLs and file names here were typed by users: {{ }} keeps them as text -->
              <td class="details">
                <template v-if="entry.event === 'LOGIN_FAILURE' || entry.event === 'REGISTER'">
                  {{ entry.details.email }}
                </template>
                <template v-else-if="entry.event === 'ROLE_CHANGED'">
                  {{ entry.details.email }}: {{ entry.details.from }} → {{ entry.details.to }}
                </template>
                <template v-else-if="entry.event === 'SCAN_CREATED'">
                  <RouterLink
                    :to="{ name: 'scan-result', params: { id: String(entry.details.scanId) } }"
                  >
                    {{ entry.details.url }}
                  </RouterLink>
                  (grade {{ entry.details.grade }})
                </template>
                <template v-else-if="entry.event === 'SCAN_BLOCKED'">
                  {{ entry.details.url }} refused
                </template>
                <template v-else-if="entry.event === 'AUDIT_UPLOADED'">
                  <RouterLink
                    :to="{ name: 'audit-report', params: { id: String(entry.details.reportId) } }"
                  >
                    {{ entry.details.fileName }}
                  </RouterLink>
                  ({{ entry.details.total }} vulnerable)
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="entries.length < logTotal">
        <button type="button" class="button" @click="loadLog(logPage + 1)">
          Show older entries
        </button>
      </p>
    </template>
  </section>
</template>

<style scoped>
.note {
  color: var(--muted);
}

.ok {
  color: var(--ok);
}

section {
  margin-top: 2rem;
}

.details {
  overflow-wrap: anywhere;
}

/* Short fixed values (dates, event names, IPs) read badly when broken mid-word */
.nowrap {
  white-space: nowrap;
  overflow-wrap: normal;
}
</style>
