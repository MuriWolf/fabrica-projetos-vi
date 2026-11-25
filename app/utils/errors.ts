const STATUS_MESSAGES: Record<number, string> = {
  400: 'Dados inválidos. Verifique as informações e tente novamente.',
  403: 'Você não tem permissão para realizar esta ação.',
  404: 'Recurso não encontrado.',
  409: 'Já existe um registro com estes dados.',
  503: 'Serviço indisponível no momento. Tente novamente mais tarde.'
}

export class ApiError extends Error {
  status: number | null
  data: unknown

  constructor(message: string, status: number | null = null, data?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

export function getErrorStatus(error: any): number | null {
  const status = error?.statusCode ?? error?.status ?? error?.response?.status

  return typeof status === 'number' ? status : null
}

export function extractApiMessage(data: unknown): string | null {
  if (!data) return null
  if (typeof data === 'string') return data.trim() || null
  if (typeof data !== 'object') return null

  const payload = data as Record<string, any>

  if (typeof payload.detail === 'string' && payload.detail.trim()) {
    return payload.detail.trim()
  }
  if (typeof payload.message === 'string' && payload.message.trim()) {
    return payload.message.trim()
  }
  if (typeof payload.title === 'string' && payload.title.trim()) {
    return payload.title.trim()
  }

  if (payload.errors && typeof payload.errors === 'object') {
    const firstError = Object.values(payload.errors)
      .flat()
      .find(value => typeof value === 'string' && value)

    if (typeof firstError === 'string') return firstError
  }

  return null
}

export function getApiErrorMessage(
  error: any,
  fallback = 'Ocorreu um erro inesperado.'
): string {
  const message = extractApiMessage(error?.data ?? error?.response?._data)
  if (message) return message

  const status = getErrorStatus(error)
  if (status && STATUS_MESSAGES[status]) return STATUS_MESSAGES[status]

  // Network failures have no HTTP status and a generic "fetch" message.
  if (error?.message && !/fetch/i.test(error.message)) return error.message

  return fallback
}

export function toApiError(error: any, fallback?: string): ApiError {
  const status = getErrorStatus(error)
  const data = error?.data ?? error?.response?._data ?? null

  return new ApiError(getApiErrorMessage(error, fallback), status, data)
}

/**
 * Maps a 409 conflict to the field that caused it when the backend message
 * mentions e-mail or CPF.
 */
export function getConflictMessage(raw?: string | null): string {
  const text = (raw || '').toLowerCase()

  if (text.includes('cpf')) return 'CPF já cadastrado.'
  if (text.includes('email') || text.includes('e-mail')) return 'E-mail já cadastrado.'

  return 'E-mail ou CPF já cadastrado.'
}
