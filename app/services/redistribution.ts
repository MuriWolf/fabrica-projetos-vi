import type {
  MlModelInfo, RedistributionBatch, RedistributionHealthUnit, RedistributionMedicine,
  RedistributionRun, RedistributionRunRequest, RedistributionService, RedistributionSuggestion
} from '../types/redistribution.ts'
import {
  buildRunRequest, isGuid, normalizeLocationKind, normalizeRunStatus,
  normalizeSuggestionStatus, RedistributionError, SUGGESTION_LIMIT, validateRejectionReason
} from '../utils/redistribution.ts'

export interface RedistributionFetchOptions {
  method?: 'GET' | 'POST'
  body?: object
  query?: Record<string, string | number>
  timeout?: number
  retry?: number
}
export interface RedistributionTransport {
  <T>(url: string, options?: RedistributionFetchOptions): Promise<T>
}

const ROOT = '/api/redistribution'
const READ_OPTIONS = { timeout: 30_000, retry: 0 } as const
const DECISION_OPTIONS = { method: 'POST', timeout: 45_000, retry: 0 } as const

function resourceId(id: string): string {
  if (!isGuid(id)) throw new RedistributionError('Informe um identificador válido (UUID).', 400)
  return id
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RedistributionError('A API retornou uma resposta fora do contrato de remanejamento.', 502, true)
  }
  return value as Record<string, unknown>
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new RedistributionError('A API retornou uma lista fora do contrato de remanejamento.', 502, true)
  return value
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new RedistributionError('A API retornou um campo textual inválido.', 502, true)
  return value
}
function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RedistributionError('A API retornou um campo numérico inválido.', 502, true)
  return value
}
function nullableText(value: unknown): string | null {
  return value == null ? null : text(value)
}

export function normalizeSuggestion(value: unknown): RedistributionSuggestion {
  const s = object(value)
  return {
    id: text(s.id), runId: text(s.runId), medicineId: text(s.medicineId), batchId: text(s.batchId),
    fromLocationId: text(s.fromLocationId), fromLocationKind: normalizeLocationKind(s.fromLocationKind),
    toLocationId: text(s.toLocationId), toLocationKind: normalizeLocationKind(s.toLocationKind),
    quantity: number(s.quantity), expirationDate: text(s.expirationDate), daysToExpiry: number(s.daysToExpiry),
    projectedWasteAtSource: number(s.projectedWasteAtSource),
    distanceKm: s.distanceKm == null ? null : number(s.distanceKm), proximityCost: number(s.proximityCost),
    status: normalizeSuggestionStatus(s.status), decidedAt: nullableText(s.decidedAt),
    decidedBy: nullableText(s.decidedBy), rejectionReason: nullableText(s.rejectionReason)
  }
}
export function normalizeRun(value: unknown): RedistributionRun {
  const r = object(value)
  return {
    id: text(r.id), createdAt: text(r.createdAt), asOf: text(r.asOf), horizonWeeks: number(r.horizonWeeks),
    modelVersion: text(r.modelVersion), servingTier: text(r.servingTier), status: normalizeRunStatus(r.status),
    warnings: list(r.warnings).map(text), unitsAtRisk: number(r.unitsAtRisk), unitsRescued: number(r.unitsRescued),
    residualWasteUnits: number(r.residualWasteUnits), alreadyExpiredBatches: number(r.alreadyExpiredBatches),
    noForecastPairs: number(r.noForecastPairs), suggestions: list(r.suggestions).map(normalizeSuggestion)
  }
}
function normalizeModel(value: unknown): MlModelInfo {
  const m = object(value)
  return {
    modelVersion: text(m.modelVersion), servingTier: text(m.servingTier), trainedAt: text(m.trainedAt),
    lastTrainWeek: text(m.lastTrainWeek), seriesCount: number(m.seriesCount), weeksOfHistory: number(m.weeksOfHistory),
    coverageQ90: m.coverageQ90 == null ? null : number(m.coverageQ90), availableVersions: list(m.availableVersions).map(text)
  }
}

/** Injectable transport keeps request policy testable without Nuxt or a live server. */
export function createRedistributionService(fetch: RedistributionTransport): RedistributionService {
  return {
    async getSuggestions(status, runId) {
      const query: Record<string, string | number> = { take: SUGGESTION_LIMIT }
      if (status !== undefined) {
        const normalized = normalizeSuggestionStatus(status)
        if (normalized === null) throw new RedistributionError('Filtro de situação inválido.', 400)
        query.status = normalized
      }
      if (runId) query.runId = resourceId(runId)
      return list(await fetch<unknown>(`${ROOT}/suggestions`, { ...READ_OPTIONS, query })).map(normalizeSuggestion)
    },
    async getRun(id) {
      return normalizeRun(await fetch<unknown>(`${ROOT}/runs/${resourceId(id)}`, READ_OPTIONS))
    },
    async generateRun(request: RedistributionRunRequest) {
      return normalizeRun(await fetch<unknown>(`${ROOT}/runs`, {
        method: 'POST', body: buildRunRequest(request), timeout: 180_000, retry: 0
      }))
    },
    async acceptSuggestion(id) {
      return normalizeSuggestion(await fetch<unknown>(`${ROOT}/suggestions/${resourceId(id)}/accept`, DECISION_OPTIONS))
    },
    async rejectSuggestion(id, reason) {
      return normalizeSuggestion(await fetch<unknown>(`${ROOT}/suggestions/${resourceId(id)}/reject`, {
        ...DECISION_OPTIONS, body: { reason: validateRejectionReason(reason) }
      }))
    },
    async getModel() {
      return normalizeModel(await fetch<unknown>(`${ROOT}/model`, READ_OPTIONS))
    },
    async getMedicines() {
      return list(await fetch<unknown>('/api/medicines', READ_OPTIONS)).map(value => {
        const medicine = object(value)
        return { id: text(medicine.id), name: text(medicine.name), dosage: text(medicine.dosage), unit: text(medicine.unit) } satisfies RedistributionMedicine
      })
    },
    async getBatches() {
      return list(await fetch<unknown>('/api/batches', READ_OPTIONS)).map(value => {
        const batch = object(value)
        return { id: text(batch.id), medicineId: text(batch.medicineId), batchNumber: text(batch.batchNumber), expirationDate: text(batch.expirationDate) } satisfies RedistributionBatch
      })
    },
    async getHealthUnits() {
      return list(await fetch<unknown>('/api/healthUnits', READ_OPTIONS)).map(value => {
        const unit = object(value)
        return { id: text(unit.id), name: text(unit.name) } satisfies RedistributionHealthUnit
      })
    }
  }
}
