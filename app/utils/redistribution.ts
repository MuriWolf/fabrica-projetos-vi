import type {
  LocationKind, RedistributionRunRequest, RedistributionSuggestion, RunFormInput,
  RunStatus, SuggestionStatus
} from '../types/redistribution.ts'

export const SUGGESTION_LIMIT = 500

export class RedistributionError extends Error {
  status: number | null
  uncertainResult: boolean

  constructor(message: string, status: number | null = null, uncertainResult = false) {
    super(message)
    this.name = 'RedistributionError'
    this.status = status
    this.uncertainResult = uncertainResult
  }
}

const STATUS_NAMES = ['Pending', 'Accepted', 'Rejected', 'Superseded']
const STATUS_LABELS = ['Pendente', 'Aceita', 'Recusada', 'Substituída']
const LOCATION_NAMES = ['Pharmacy', 'HealthUnit']

function enumValue(value: unknown, names: string[]): number | null {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0 && value < names.length ? value : null
  if (typeof value !== 'string' || !value.trim()) return null
  const candidate = value.trim()
  if (/^\d+$/.test(candidate)) return enumValue(Number(candidate), names)
  const index = names.findIndex(name => name.toLowerCase() === candidate.toLowerCase())
  return index < 0 ? null : index
}

export function normalizeSuggestionStatus(value: unknown): SuggestionStatus | null {
  return enumValue(value, STATUS_NAMES) as SuggestionStatus | null
}
export function normalizeLocationKind(value: unknown): LocationKind | null {
  return enumValue(value, LOCATION_NAMES) as LocationKind | null
}
export function normalizeRunStatus(value: unknown): RunStatus | null {
  return enumValue(value, ['Succeeded', 'Failed']) as RunStatus | null
}
export function suggestionStatusLabel(value: unknown): string {
  const status = normalizeSuggestionStatus(value)
  return status === null ? 'Status desconhecido' : STATUS_LABELS[status]!
}
export function suggestionStatusColor(value: unknown): 'warning' | 'success' | 'error' | 'neutral' {
  const status = normalizeSuggestionStatus(value)
  return status === 0 ? 'warning' : status === 1 ? 'success' : status === 2 ? 'error' : 'neutral'
}
export function isGuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
export function canDecideSuggestion(suggestion: RedistributionSuggestion): boolean {
  return normalizeSuggestionStatus(suggestion.status) === 0
    && normalizeLocationKind(suggestion.fromLocationKind) !== null
    && normalizeLocationKind(suggestion.toLocationKind) !== null
    && [suggestion.id, suggestion.runId, suggestion.medicineId, suggestion.batchId,
      suggestion.fromLocationId, suggestion.toLocationId].every(isGuid)
    && Number.isSafeInteger(suggestion.quantity) && suggestion.quantity > 0
    && (suggestion.fromLocationId !== suggestion.toLocationId
      || suggestion.fromLocationKind !== suggestion.toLocationKind)
}

export function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const year = Number(value.slice(0, 4))
  if (year < 1) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function buildRunRequest(input: RunFormInput = {}): RedistributionRunRequest {
  const result: RedistributionRunRequest = {}
  if (input.asOf != null && input.asOf !== '') {
    if (!isDateOnly(input.asOf)) throw new RedistributionError('Informe uma data de referência válida (AAAA-MM-DD).', 400)
    result.asOf = input.asOf
  }
  const bounds = {
    leadTimeDays: [0, 30, true, 'Prazo de transporte'],
    minShelfLifeDays: [0, 365, true, 'Validade mínima na chegada'],
    minTransferQty: [1, 100000, true, 'Quantidade mínima'],
    donorDemandZ: [0, 3, false, 'Margem de demanda da origem'],
    receiverDemandZ: [0, 3, false, 'Margem de demanda do destino'],
    maxDistanceKm: [0.1, 100000, false, 'Distância máxima']
  } as const
  for (const key of Object.keys(bounds) as Array<keyof typeof bounds>) {
    const raw = input[key]
    if (raw == null || (typeof raw === 'string' && !raw.trim())) continue
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN
    const [min, max, integer, label] = bounds[key]
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      throw new RedistributionError(`${label}: informe ${integer ? 'um número inteiro' : 'um número'} entre ${min} e ${max}.`, 400)
    }
    result[key] = value
  }
  return result
}

export function validateRejectionReason(reason: string): string {
  const trimmed = typeof reason === 'string' ? reason.trim() : ''
  if (trimmed.length < 3 || trimmed.length > 500) {
    throw new RedistributionError('Informe um motivo de recusa com 3 a 500 caracteres, sem contar espaços nas extremidades.', 400)
  }
  return trimmed
}

// Validity is a calendar date. Local timezone conversion would shift midnight UTC to yesterday in Brazil.
export function formatDateOnly(value?: string | null): string {
  const day = value?.slice(0, 10)
  if (!isDateOnly(day)) return '—'
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`
}
export function formatDistance(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value < 0) return 'Não informada'
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`
}

function problemMessage(data: unknown): string | null {
  if (typeof data === 'string') return data.trim() || null
  if (!data || typeof data !== 'object') return null
  const problem = data as Record<string, unknown>
  if (typeof problem.detail === 'string' && problem.detail.trim()) return problem.detail.trim()
  if (problem.errors && typeof problem.errors === 'object') {
    const messages = Object.values(problem.errors).flat().filter((entry): entry is string => typeof entry === 'string' && !!entry.trim())
    if (messages.length) return messages.join(' ')
  }
  if (typeof problem.message === 'string' && problem.message.trim()) return problem.message.trim()
  // Generic ProblemDetails titles are less useful than the operation-specific fallbacks below.
  return null
}

export function redistributionError(error: unknown, mutation = false): RedistributionError {
  if (error instanceof RedistributionError) return error
  const source = (error && typeof error === 'object' ? error : {}) as Record<string, any>
  const rawStatus = source.statusCode ?? source.status ?? source.response?.status
  const status = typeof rawStatus === 'number' && rawStatus > 0 ? rawStatus : null
  const detail = problemMessage(source.data ?? source.response?._data)
  const defaults: Record<number, string> = {
    400: 'Verifique os parâmetros informados para o remanejamento.',
    401: 'Sua sessão expirou. Entre novamente para continuar.',
    403: 'Você não tem permissão para realizar esta operação.',
    404: 'A execução ou sugestão não foi encontrada. Atualize a lista.',
    409: 'Os dados mudaram ou há uma análise em andamento. Atualize a lista antes de decidir.',
    503: 'O serviço de previsão está indisponível. As sugestões existentes continuam disponíveis.'
  }
  const uncertain = mutation && (status === null || status >= 500 && status !== 503)
  const fallback = status === null
    ? 'Não foi possível confirmar a resposta do servidor. Verifique sua conexão.'
    : defaults[status] || 'Não foi possível concluir a operação de remanejamento.'
  const message = (detail || fallback) + (uncertain
    ? ' O resultado da operação é incerto: atualize as sugestões antes de tentar novamente; a ação pode já ter sido concluída.'
    : '')
  return new RedistributionError(message, status, uncertain)
}
