import type { RouteRecordRaw } from 'vue-router'
import AppLayout from '@/layouts/AppLayout.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'
// Loads the RouteMeta types (requiresAuth, roles, title) wherever routes are read
import './meta'

export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: AppLayout,
    // Set once on the parent: every page added here is protected by default
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        name: 'dashboard',
        component: () => import('@/pages/DashboardPage.vue'),
        meta: { title: 'Dashboard' },
      },
      {
        path: 'scans/new',
        name: 'new-scan',
        component: () => import('@/pages/NewScanPage.vue'),
        meta: { title: 'New scan' },
      },
      {
        path: 'scans/:id',
        name: 'scan-result',
        component: () => import('@/pages/ScanResultPage.vue'),
        meta: { title: 'Scan result' },
      },
      {
        path: 'audits',
        name: 'audits',
        component: () => import('@/pages/AuditsPage.vue'),
        meta: { title: 'npm audits' },
      },
      {
        path: 'audits/:id',
        name: 'audit-report',
        component: () => import('@/pages/AuditReportPage.vue'),
        meta: { title: 'Audit report' },
      },
      {
        path: 'admin',
        name: 'admin',
        component: () => import('@/pages/AdminPage.vue'),
        meta: { title: 'Admin', roles: ['ADMIN'] },
      },
    ],
  },
  {
    path: '/',
    component: AuthLayout,
    children: [
      {
        path: 'login',
        name: 'login',
        component: () => import('@/pages/LoginPage.vue'),
        meta: { title: 'Sign in', guestOnly: true },
      },
      {
        path: 'register',
        name: 'register',
        component: () => import('@/pages/RegisterPage.vue'),
        meta: { title: 'Create account', guestOnly: true },
      },
      {
        path: ':pathMatch(.*)*',
        name: 'not-found',
        component: () => import('@/pages/NotFoundPage.vue'),
        meta: { title: 'Page not found' },
      },
    ],
  },
]
