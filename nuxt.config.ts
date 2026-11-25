// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  ui: {
    colorMode: false
  },
  runtimeConfig: {
    // Server-side only (SSR/container). Override with NUXT_API_BASE_URL.
    // Leave empty to reuse the public URL below.
    apiBaseUrl: '',
    // Target used by the optional Nitro /api proxy. Override with NUXT_API_PROXY_TARGET.
    apiProxyTarget: 'http://localhost:5080',
    public: {
      // Override with NUXT_PUBLIC_API_BASE_URL. Use "/" to route through the
      // Nitro proxy when the browser cannot reach the backend directly.
      apiBaseUrl: 'http://localhost:5080',
      // Override with NUXT_PUBLIC_USE_MOCKS=false when the backend is ready
      useMocks: true
    }
  }
})
