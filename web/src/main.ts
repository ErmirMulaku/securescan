import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import { createAppRouter } from './router'
import './assets/base.css'

const app = createApp(App)

// Pinia first: the router guard reads the auth store during the very first navigation
app.use(createPinia())
app.use(createAppRouter())

app.mount('#app')
