import { createRedistributionService } from '../services/redistribution'
import type { RedistributionFetchOptions } from '../services/redistribution'
import { createRedistributionMock, createRedistributionMockState } from '../mocks/redistribution'
import type { MockRedistributionState } from '../mocks/redistribution'
import type {
  MlModelInfo, RedistributionBatch, RedistributionHealthUnit, RedistributionMedicine,
  RedistributionRun, RedistributionRunRequest, RedistributionSuggestion
} from '../types/redistribution'
import {
  buildRunRequest, canDecideSuggestion, normalizeLocationKind, redistributionError,
  RedistributionError, SUGGESTION_LIMIT, validateRejectionReason
} from '../utils/redistribution'

export function useRedistribution() {
  const config = useRuntimeConfig()
  const api = useApi()
  const { token, user } = useAuth()
  const isMock = computed(() => config.public.useMocks === true || String(config.public.useMocks) === 'true')
  const remote = createRedistributionService(<T>(url: string, options?: RedistributionFetchOptions) => api<T>(url, options))

  const suggestions = useState<RedistributionSuggestion[]>('redistribution_suggestions', () => [])
  const currentRun = useState<RedistributionRun | null>('redistribution_run', () => null)
  const model = useState<MlModelInfo | null>('redistribution_model', () => null)
  const medicines = useState<RedistributionMedicine[]>('redistribution_medicines', () => [])
  const batches = useState<RedistributionBatch[]>('redistribution_batches', () => [])
  const healthUnits = useState<RedistributionHealthUnit[]>('redistribution_units', () => [])
  const loading = useState<boolean>('redistribution_loading', () => false)
  const modelLoading = useState<boolean>('redistribution_model_loading', () => false)
  const generating = useState<boolean>('redistribution_generating', () => false)
  const decidingId = useState<string | null>('redistribution_deciding', () => null)
  const needsReconciliation = useState<boolean>('redistribution_needs_reconciliation', () => false)
  const error = useState<string | null>('redistribution_error', () => null)
  const modelError = useState<string | null>('redistribution_model_error', () => null)
  const catalogWarning = useState<string | null>('redistribution_catalog_warning', () => null)
  const listMayBeTruncated = useState<boolean>('redistribution_truncated', () => false)
  const selectedStatus = useState<number | undefined>('redistribution_status_filter', () => undefined)
  const selectedRunId = useState<string | undefined>('redistribution_run_filter', () => undefined)
  const session = useState<string>('redistribution_session', () => '')
  const sessionVersion = useState<number>('redistribution_session_version', () => 0)
  const listRequest = useState<number>('redistribution_list_request', () => 0)
  const modelRequest = useState<number>('redistribution_model_request', () => 0)
  const mockState = useState<MockRedistributionState>('redistribution_mock', createRedistributionMockState)

  const medicineIndex = computed(() => new Map(medicines.value.map(item => [item.id, item])))
  const batchIndex = computed(() => new Map(batches.value.map(item => [item.id, item])))
  const unitIndex = computed(() => new Map(healthUnits.value.map(item => [item.id, item])))

  function resetSession() {
    sessionVersion.value++
    listRequest.value++
    modelRequest.value++
    suggestions.value = []
    currentRun.value = null
    model.value = null
    medicines.value = []
    batches.value = []
    healthUnits.value = []
    loading.value = modelLoading.value = generating.value = false
    decidingId.value = null
    needsReconciliation.value = false
    error.value = modelError.value = catalogWarning.value = null
    selectedStatus.value = selectedRunId.value = undefined
    listMayBeTruncated.value = false
    mockState.value = createRedistributionMockState()
  }
  // Do not reuse one account's decisions after logout/login, or accept late responses from its old session.
  watch(() => `${isMock.value ? 'mock' : 'api'}:${token.value}`, identity => {
    if (session.value === identity) return
    resetSession()
    session.value = identity
  }, { immediate: true, flush: 'sync' })

  const service = () => isMock.value ? createRedistributionMock(mockState.value, user.value?.email) : remote
  const active = (version: number) => sessionVersion.value === version
  function requireSession() {
    if (!token.value) throw new RedistributionError('Entre novamente para consultar o remanejamento.', 401)
  }
  function assertCanMutate() {
    requireSession()
    if (generating.value || decidingId.value) throw new RedistributionError('Aguarde a operação em andamento antes de iniciar outra.', 409)
    if (needsReconciliation.value) throw new RedistributionError('O resultado da última operação é incerto. Atualize as sugestões para conferir o estado antes de realizar outra ação.', 409)
  }
  function visible(s: RedistributionSuggestion): boolean {
    return (selectedStatus.value === undefined || s.status === selectedStatus.value)
      && (!selectedRunId.value || s.runId === selectedRunId.value)
  }

  async function loadSuggestions(status?: number, runId?: string): Promise<RedistributionSuggestion[] | null> {
    const filterChanged = selectedStatus.value !== status || selectedRunId.value !== (runId || undefined)
    selectedStatus.value = status
    selectedRunId.value = runId || undefined
    if (filterChanged) {
      // Never display rows from the previous filter as if the new server query had succeeded.
      suggestions.value = []
      listMayBeTruncated.value = false
    }
    if (currentRun.value && currentRun.value.id !== runId) currentRun.value = null
    const version = sessionVersion.value
    const request = ++listRequest.value
    loading.value = true
    error.value = null
    try {
      requireSession()
      const result = await service().getSuggestions(status, runId)
      if (!active(version) || request !== listRequest.value) return null
      suggestions.value = result
      listMayBeTruncated.value = result.length >= SUGGESTION_LIMIT
      return result
    } catch (cause) {
      if (active(version) && request === listRequest.value) error.value = redistributionError(cause).message
      return null
    } finally {
      if (active(version) && request === listRequest.value) loading.value = false
    }
  }

  async function loadModel(): Promise<MlModelInfo | null> {
    const version = sessionVersion.value
    const request = ++modelRequest.value
    modelLoading.value = true
    modelError.value = null
    try {
      requireSession()
      const result = await service().getModel()
      if (!active(version) || request !== modelRequest.value) return null
      model.value = result
      return result
    } catch (cause) {
      if (active(version) && request === modelRequest.value) modelError.value = redistributionError(cause).message
      return null
    } finally {
      if (active(version) && request === modelRequest.value) modelLoading.value = false
    }
  }

  async function loadRun(id: string): Promise<RedistributionRun | null> {
    const changedRun = selectedRunId.value !== id
    selectedRunId.value = id
    if (changedRun) {
      suggestions.value = []
      currentRun.value = null
      listMayBeTruncated.value = false
    }
    const status = selectedStatus.value
    const version = sessionVersion.value
    const request = ++listRequest.value
    loading.value = true
    error.value = null
    try {
      requireSession()
      const result = await service().getRun(id)
      if (!active(version) || request !== listRequest.value) return null
      // A status filter must go to the server, not filter only the first 500 rows of a run.
      const rows = status !== undefined
        ? await service().getSuggestions(status, id)
        : result.suggestions
      if (!active(version) || request !== listRequest.value) return null
      // Commit the execution and its visible rows together; partial reads never mix runs.
      currentRun.value = result
      suggestions.value = rows
      listMayBeTruncated.value = rows.length >= SUGGESTION_LIMIT
      return result
    } catch (cause) {
      if (active(version) && request === listRequest.value) {
        const failure = redistributionError(cause)
        error.value = failure.message
        if (failure.status === 404) {
          currentRun.value = null
          suggestions.value = []
          listMayBeTruncated.value = false
        }
      }
      return null
    } finally {
      if (active(version) && request === listRequest.value) loading.value = false
    }
  }

  async function loadCatalogs(): Promise<void> {
    const version = sessionVersion.value
    try {
      requireSession()
      const source = service()
      const results = await Promise.allSettled([source.getMedicines(), source.getBatches(), source.getHealthUnits()] as const)
      if (!active(version)) return
      const [medicineResult, batchResult, unitResult] = results
      if (medicineResult.status === 'fulfilled') medicines.value = medicineResult.value
      if (batchResult.status === 'fulfilled') batches.value = batchResult.value
      if (unitResult.status === 'fulfilled') healthUnits.value = unitResult.value
      const failures = results.filter(result => result.status === 'rejected').length
      catalogWarning.value = failures
        ? 'Alguns nomes não puderam ser carregados. Os identificadores continuam disponíveis para conferência.'
        : null
    } catch (cause) {
      if (active(version)) catalogWarning.value = redistributionError(cause).message
    }
  }

  // A reconciliation failure must not turn a confirmed decision into a failed mutation.
  async function reconcileConflict(version: number): Promise<void> {
    const request = ++listRequest.value
    const source = service()
    const runId = currentRun.value?.id
    const results = await Promise.allSettled([
      source.getSuggestions(selectedStatus.value, selectedRunId.value),
      runId ? source.getRun(runId) : Promise.resolve(null)
    ] as const)
    if (!active(version) || request !== listRequest.value) return
    const [listResult, runResult] = results
    if (listResult.status === 'fulfilled') {
      suggestions.value = listResult.value
      listMayBeTruncated.value = listResult.value.length >= SUGGESTION_LIMIT
    }
    // A pending-only list cannot tell us which hidden suggestion was accepted elsewhere.
    // Reload the run separately so its detail no longer keeps that stale pending state.
    if (runResult.status === 'fulfilled' && runResult.value) currentRun.value = runResult.value
    // Preserve the original 409 if either read failed; an operator can explicitly retry a read.
  }

  async function generateRun(input: RedistributionRunRequest): Promise<RedistributionRun> {
    assertCanMutate()
    const request = buildRunRequest(input)
    const version = sessionVersion.value
    ++listRequest.value
    loading.value = false
    generating.value = true
    error.value = null
    try {
      const result = await service().generateRun(request)
      if (!active(version)) throw new RedistributionError('A sessão mudou durante a análise. Entre novamente para consultar o resultado.', 401)
      // Also invalidate a read started while this mutation was in flight.
      ++listRequest.value
      loading.value = false
      // Creation returns the full new run; keep these rows even if a later optional read fails.
      currentRun.value = result
      selectedRunId.value = result.id
      suggestions.value = result.suggestions.filter(visible)
      listMayBeTruncated.value = false
      return result
    } catch (cause) {
      const failure = redistributionError(cause, true)
      if (active(version)) {
        error.value = failure.message
        if (failure.uncertainResult) needsReconciliation.value = true
        if (failure.status === 409) await reconcileConflict(version)
      }
      throw failure
    } finally {
      if (active(version)) generating.value = false
    }
  }

  async function decide(id: string, reason?: string): Promise<RedistributionSuggestion> {
    assertCanMutate()
    const existing = suggestions.value.find(s => s.id === id) || currentRun.value?.suggestions.find(s => s.id === id)
    if (existing && !canDecideSuggestion(existing)) throw new RedistributionError('Esta sugestão não pode ser decidida. Atualize a lista.', 409)
    const trimmed = reason === undefined ? undefined : validateRejectionReason(reason)
    const version = sessionVersion.value
    ++listRequest.value
    loading.value = false
    decidingId.value = id
    error.value = null
    try {
      const result = trimmed === undefined
        ? await service().acceptSuggestion(id)
        : await service().rejectSuggestion(id, trimmed)
      if (!active(version)) throw new RedistributionError('A sessão mudou durante a decisão. Entre novamente e confira o estado da sugestão.', 401)
      ++listRequest.value
      loading.value = false
      suggestions.value = suggestions.value.map(s => s.id === result.id ? result : s).filter(visible)
      if (currentRun.value) currentRun.value = {
        ...currentRun.value,
        suggestions: currentRun.value.suggestions.map(s => s.id === result.id ? result : s)
      }
      return result
    } catch (cause) {
      const failure = redistributionError(cause, true)
      if (active(version)) {
        error.value = failure.message
        if (failure.uncertainResult) needsReconciliation.value = true
        if (failure.status === 409) await reconcileConflict(version)
      }
      throw failure
    } finally {
      if (active(version)) decidingId.value = null
    }
  }

  /**
   * Explicitly reload the server's global snapshot after an uncertain POST.
   * An old run/status filter could hide a newly created run, so filtered reads do
   * not release this guard. This is a read only: it never repeats the mutation.
   */
  async function reconcile(): Promise<boolean> {
    if (generating.value || decidingId.value) return false
    const version = sessionVersion.value
    const request = ++listRequest.value
    loading.value = true
    error.value = null
    try {
      requireSession()
      const result = await service().getSuggestions()
      if (!active(version) || request !== listRequest.value) return false
      selectedStatus.value = undefined
      selectedRunId.value = undefined
      currentRun.value = null
      suggestions.value = result
      listMayBeTruncated.value = result.length >= SUGGESTION_LIMIT
      needsReconciliation.value = false
      return true
    } catch (cause) {
      if (active(version) && request === listRequest.value) error.value = redistributionError(cause).message
      return false
    } finally {
      if (active(version) && request === listRequest.value) loading.value = false
    }
  }

  async function refresh(): Promise<void> {
    await Promise.allSettled([
      needsReconciliation.value ? reconcile() : loadSuggestions(selectedStatus.value, selectedRunId.value),
      loadModel(), loadCatalogs()
    ])
  }
  const medicineName = (id: string) => {
    const medicine = medicineIndex.value.get(id)
    return medicine ? `${medicine.name}${medicine.dosage ? ` ${medicine.dosage}` : ''}` : `Medicamento · ${id}`
  }
  const medicineUnit = (id: string) => medicineIndex.value.get(id)?.unit || 'unidades'
  const batchNumber = (id: string) => batchIndex.value.get(id)?.batchNumber || `Lote · ${id}`
  function locationName(id: string, kind: unknown): string {
    const normalized = normalizeLocationKind(kind)
    if (normalized === 1) return unitIndex.value.get(id)?.name || `Unidade de saúde · ${id}`
    // No /api/pharmacies endpoint exists in the supplied backend.
    if (normalized === 0) return `Farmácia · ${id}`
    return `Local não identificado · ${id}`
  }

  return {
    suggestions, currentRun, model, loading, modelLoading, generating, decidingId, error,
    modelError, catalogWarning, medicines, batches, healthUnits, isMock, listMayBeTruncated,
    selectedStatus, selectedRunId, needsReconciliation,
    loadSuggestions, loadModel, loadRun, generateRun, loadCatalogs, refresh, reconcile,
    acceptSuggestion: (id: string) => decide(id),
    rejectSuggestion: (id: string, reason: string) => decide(id, reason),
    medicineName, medicineUnit, batchNumber, locationName
  }
}
