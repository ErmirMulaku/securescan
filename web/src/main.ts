import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import { http } from './api/http'
import { installAuthInterceptors } from './api/interceptors'
import { createAppRouter } from './router'
import { useAuthStore } from './stores/auth'
import './assets/base.css'

const app = createApp(App)
const pinia = createPinia()

// Pinia first: the router guard reads the auth store during the very first navigation
app.use(pinia)
const router = createAppRouter()
installAuthInterceptors(http, useAuthStore(pinia), router)
app.use(router)

app.mount('#app')
