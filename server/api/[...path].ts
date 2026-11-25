/**
 * Optional same-origin proxy for the backend.
 *
 * Set NUXT_PUBLIC_API_BASE_URL=/ in the browser and point
 * NUXT_API_PROXY_TARGET to the backend reachable from the Nuxt server
 * (for example http://api:8080 in Docker).
 */
export default defineEventHandler((event) => {
  const config = useRuntimeConfig()
  const path = getRouterParam(event, 'path') || ''
  const target = String(config.apiProxyTarget || config.public.apiBaseUrl || '')
    .replace(/\/+$/, '')

  if (!target) {
    throw createError({
      statusCode: 503,
      statusMessage: 'API proxy target is not configured.'
    })
  }

  const url = event.node.req.url || ''
  const search = url.includes('?') ? url.slice(url.indexOf('?')) : ''

  return proxyRequest(event, `${target}/api/${path}${search}`)
})
