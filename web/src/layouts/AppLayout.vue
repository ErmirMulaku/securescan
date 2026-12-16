<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
import ApiStatus from '@/components/ApiStatus.vue'
import UserMenu from '@/components/UserMenu.vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
</script>

<template>
  <div class="app-layout">
    <a class="skip-link" href="#main">Skip to main content</a>

    <header class="topbar">
      <RouterLink to="/" class="brand">SecureScan</RouterLink>
      <UserMenu />
    </header>

    <nav class="sidenav" aria-label="Main">
      <ul>
        <li><RouterLink to="/">Dashboard</RouterLink></li>
        <li><RouterLink to="/scans/new">New scan</RouterLink></li>
        <li><RouterLink to="/audits">npm audits</RouterLink></li>
        <!-- Hidden for comfort only: the router guard (and later the API) is what blocks members -->
        <li v-if="auth.isAdmin"><RouterLink to="/admin">Admin</RouterLink></li>
      </ul>
    </nav>

    <main id="main" class="content" tabindex="-1">
      <RouterView />
    </main>

    <footer class="footer">
      <ApiStatus />
    </footer>
  </div>
</template>

<style scoped>
.app-layout {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 14rem 1fr;
  grid-template-rows: auto 1fr auto;
  grid-template-areas:
    'topbar topbar'
    'sidenav content'
    'sidenav footer';
}

.topbar {
  grid-area: topbar;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.75rem 1rem;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.brand {
  font-weight: 700;
  font-size: 1.125rem;
  color: var(--text);
  text-decoration: none;
}

.sidenav {
  grid-area: sidenav;
  padding: 1rem 0.75rem;
  background: var(--surface);
  border-right: 1px solid var(--border);
}

.sidenav ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.25rem;
}

.sidenav a {
  display: block;
  padding: 0.5rem 0.75rem;
  border-radius: 0.375rem;
  color: var(--text);
  text-decoration: none;
}

.sidenav a:hover {
  background: var(--hover);
}

/* RouterLink sets aria-current="page" on the exact match: style that, not a class name */
.sidenav a[aria-current='page'] {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.content {
  grid-area: content;
  padding: 1.5rem;
  min-width: 0;
}

.footer {
  grid-area: footer;
  padding: 0.75rem 1.5rem;
  border-top: 1px solid var(--border);
}

/* Below 768 px the side menu becomes a row of links under the top bar */
@media (max-width: 767px) {
  .app-layout {
    grid-template-columns: 1fr;
    grid-template-areas:
      'topbar'
      'sidenav'
      'content'
      'footer';
    grid-template-rows: auto auto 1fr auto;
  }

  .sidenav {
    padding: 0.5rem;
    border-right: none;
    border-bottom: 1px solid var(--border);
  }

  .sidenav ul {
    display: flex;
    flex-wrap: wrap;
  }

  .content {
    padding: 1rem;
  }
}
</style>
