import type {
  MlModelInfo, RedistributionBatch, RedistributionHealthUnit, RedistributionMedicine,
  RedistributionRun, RedistributionRunRequest, RedistributionService, RedistributionSuggestion
} from '../types/redistribution.ts'
import { buildRunRequest, RedistributionError, SUGGESTION_LIMIT, validateRejectionReason } from '../utils/redistribution.ts'

/** Demonstration only: IDs of catalog entities come from the attached CSV; decisions and quantities are fixtures. */
export const MOCK_AS_OF = '2026-10-26'
const FROM = '1a6344ff-998e-41e5-9ae2-bd02a6a806cf'
const TO = '361e3e8e-461b-4e2a-83ad-8d6f9658ad4f'
const OTHER_UNIT = '01e67b28-c426-4746-96c6-966f2d009b49'
const MEDICINE = '6f47d940-d47f-400b-8433-89c3f9addc8e'
const BATCH = 'cb5b0f7f-4859-4e0b-824c-f12deec5a891'
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export const MOCK_MEDICINES: RedistributionMedicine[] = [
  { id: MEDICINE, name: 'Omeprazol', dosage: '20 mg', unit: 'caixa' }
]
export const MOCK_BATCHES: RedistributionBatch[] = [
  { id: BATCH, medicineId: MEDICINE, batchNumber: 'L2607-6497', expirationDate: '2026-11-19T00:00:00Z' }
]
export const MOCK_HEALTH_UNITS: RedistributionHealthUnit[] = [
  { id: TO, name: 'UBS Lácio (mock)' },
  { id: OTHER_UNIT, name: 'UBS Vila Nova (mock)' }
]
export const MOCK_MODEL: MlModelInfo = {
  modelVersion: 'demo-20261026-baseline', servingTier: 'baseline', trainedAt: '2026-10-26T08:00:00Z',
  lastTrainWeek: '2026-10-19', seriesCount: 264, weeksOfHistory: 156,
  coverageQ90: null, availableVersions: ['demo-20261026-baseline']
}

export interface MockRedistributionState {
  sequence: number
  runInProgress: boolean
  runs: Record<string, RedistributionRun>
  suggestions: RedistributionSuggestion[]
}
function runId(sequence: number): string {
  return `d0000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`
}
function suggestionsFor(sequence: number, asOf: string): RedistributionSuggestion[] {
  const days = Math.round((Date.parse('2026-11-19T00:00:00Z') - Date.parse(`${asOf}T00:00:00Z`)) / 86_400_000)
  return [120, 48, 24].map((quantity, index) => ({
    id: `f0000000-0000-4000-8000-${String(sequence * 10 + index).padStart(12, '0')}`,
    runId: runId(sequence), medicineId: MEDICINE, batchId: BATCH,
    fromLocationId: index === 2 ? OTHER_UNIT : FROM, fromLocationKind: index === 2 ? 1 : 0,
    toLocationId: index === 1 ? OTHER_UNIT : TO, toLocationKind: 1,
    quantity, expirationDate: '2026-11-19T00:00:00Z', daysToExpiry: days,
    projectedWasteAtSource: index === 2 ? 32 : 180,
    distanceKm: null, proximityCost: index === 1 ? 2 : 1,
    status: 0, decidedAt: null, decidedBy: null, rejectionReason: null
  }))
}
function buildMockRun(sequence: number, request: RedistributionRunRequest): RedistributionRun {
  const asOf = request.asOf || MOCK_AS_OF
  // Parameters have visible effects while staying a deterministic UI fixture, never a second ML implementation.
  const suggestions = suggestionsFor(sequence, asOf).filter(s =>
    s.quantity >= (request.minTransferQty ?? 1)
    && s.daysToExpiry >= (request.leadTimeDays ?? 2) + (request.minShelfLifeDays ?? 7)
  )
  return {
    id: runId(sequence), createdAt: `2026-10-26T${String(8 + sequence % 12).padStart(2, '0')}:30:00Z`,
    asOf, horizonWeeks: 12, modelVersion: MOCK_MODEL.modelVersion, servingTier: 'baseline', status: 0,
    warnings: [
      'Demonstração com sugestões fictícias e data de referência histórica. Nenhum estoque real é alterado.',
      'Modelo estatístico (baseline). A distância não está disponível; proximidade por CEP.',
      'Nesta demonstração, somente data, quantidade mínima e prazos filtram os exemplos; as margens de demanda não são calculadas.'
    ],
    unitsAtRisk: 224, unitsRescued: suggestions.reduce((sum, s) => sum + s.quantity, 0),
    residualWasteUnits: 224 - suggestions.reduce((sum, s) => sum + s.quantity, 0),
    alreadyExpiredBatches: 1, noForecastPairs: 2, suggestions
  }
}
export function createRedistributionMockState(): MockRedistributionState {
  const run = buildMockRun(1, {})
  return { sequence: 1, runInProgress: false, runs: { [run.id]: clone(run) }, suggestions: clone(run.suggestions) }
}

/** State belongs to the current Nuxt session, never a process-level singleton or the stock mock. */
export function createRedistributionMock(state: MockRedistributionState, decidedBy = 'revisor@mock.local'): RedistributionService {
  function findRun(id: string): RedistributionRun {
    const run = state.runs[id]
    if (!run) throw new RedistributionError('Execução de remanejamento não encontrada.', 404)
    return { ...clone(run), suggestions: state.suggestions.filter(s => s.runId === id).map(clone) }
  }
  function decide(id: string, accepted: boolean, reason?: string): RedistributionSuggestion {
    const suggestion = state.suggestions.find(s => s.id === id)
    if (!suggestion) throw new RedistributionError('Sugestão de remanejamento não encontrada.', 404)
    if (suggestion.status !== 0) throw new RedistributionError('A sugestão não está pendente (já decidida ou substituída).', 409)
    suggestion.status = accepted ? 1 : 2
    suggestion.decidedAt = '2026-10-26T14:00:00Z'
    suggestion.decidedBy = decidedBy
    suggestion.rejectionReason = accepted ? null : reason!
    return clone(suggestion)
  }
  return {
    async getSuggestions(status, id) {
      return clone(state.suggestions.filter(s => (status === undefined || s.status === status) && (!id || s.runId === id))
        .sort((a, b) => a.daysToExpiry - b.daysToExpiry || b.projectedWasteAtSource - a.projectedWasteAtSource)
        .slice(0, SUGGESTION_LIMIT))
    },
    async getRun(id) { return findRun(id) },
    async generateRun(input) {
      if (state.runInProgress) throw new RedistributionError('Já existe uma execução de remanejamento em andamento.', 409)
      const request = buildRunRequest(input)
      state.runInProgress = true
      try {
        await Promise.resolve()
        const run = buildMockRun(++state.sequence, request)
        state.suggestions.forEach(s => { if (s.status === 0) s.status = 3 })
        state.suggestions.push(...clone(run.suggestions))
        state.runs[run.id] = clone(run)
        return clone(run)
      } finally { state.runInProgress = false }
    },
    async acceptSuggestion(id) { return decide(id, true) },
    async rejectSuggestion(id, reason) { return decide(id, false, validateRejectionReason(reason)) },
    async getModel() { return clone(MOCK_MODEL) },
    async getMedicines() { return clone(MOCK_MEDICINES) },
    async getBatches() { return clone(MOCK_BATCHES) },
    async getHealthUnits() { return clone(MOCK_HEALTH_UNITS) }
  }
}
