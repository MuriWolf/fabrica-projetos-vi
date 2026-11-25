interface ApiRuntimeConfig {
  apiBaseUrl?: string
  public: {
    apiBaseUrl?: string
  }
}

/**
 * On the server (SSR/container) the API can be reached through an internal URL,
 * while the browser keeps using the public URL. Both are trimmed so callers can
 * safely concatenate paths.
 */
export function resolveApiBaseUrl(config: ApiRuntimeConfig): string {
  const serverBase = import.meta.server ? config.apiBaseUrl : ''

  return (serverBase || config.public.apiBaseUrl || '').replace(/\/+$/, '')
}
