<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { fakeScans } from '@/fake/scans'
import { useAuthStore } from '@/stores/auth'
import { formatDate } from '@/utils/formatDate'

const auth = useAuthStore()
</script>

<template>
  <h1>Dashboard</h1>
  <p>
    Welcome, <strong>{{ auth.user?.email }}</strong>.
  </p>
  <p><RouterLink to="/scans/new" class="button primary">New scan</RouterLink></p>

  <h2>Recent scans</h2>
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
        <tr v-for="scan in fakeScans" :key="scan.id">
          <td>
            <RouterLink :to="{ name: 'scan-result', params: { id: scan.id } }">{{
              scan.url
            }}</RouterLink>
          </td>
          <td>{{ scan.grade }}</td>
          <td>{{ formatDate(scan.scannedAt) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
