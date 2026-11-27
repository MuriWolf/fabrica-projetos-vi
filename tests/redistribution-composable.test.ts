import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { extname } from 'node:path'
import { after, describe, it } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { computed, effectScope, ref, watch, type Ref } from 'vue'
import type { RedistributionFetchOptions } from '../app/services/redistribution.ts'
import type { MlModelInfo, RedistributionRun, RedistributionRunRequest, RedistributionSuggestion } from '../app/types/redistribution.ts'
import { runFixture, suggestionFixture } from './fixtures/redistribution.ts'

// Nuxt resolves extensionless app imports. Native Node tests need the same relative .ts resolution.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !extname(specifier)) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  }
})
after(() => hooks.deregister())

interface Composable {
  suggestions: Ref<RedistributionSuggestion[]>
  currentRun: Ref<RedistributionRun | null>
  model: Ref<MlModelInfo | null>
  loading: Ref<boolean>
  generating: Ref<boolean>
  decidingId: Ref<string | null>
  error: Ref<string | null>
  modelError: Ref<string | null>
  needsReconciliation: Ref<boolean>
  catalogWarning: Ref<string | null>
  selectedStatus: Ref<number | undefined>
  selectedRunId: Ref<string | undefined>
  medicines: Ref<unknown[]>
  healthUnits: Ref<unknown[]>
  loadSuggestions(status?: number, runId?: string): Promise<RedistributionSuggestion[] | null>
  loadRun(id: string): Promise<RedistributionRun | null>
  loadModel(): Promise<MlModelInfo | null>
  loadCatalogs(): Promise<void>
  reconcile(): Promise<boolean>
  generateRun(input: RedistributionRunRequest): Promise<RedistributionRun>
  acceptSuggestion(id: string): Promise<RedistributionSuggestion>
  rejectSuggestion(id: string, reason: string): Promise<RedistributionSuggestion>
}

const modulePath = new URL('../app/composables/useRedistribution.ts', import.meta.url).href
const { useRedistribution } = await import(modulePath) as { useRedistribution(): Composable }

interface Request {
  url: string
  options?: RedistributionFetchOptions
  resolve(value: unknown): void
  reject(error: unknown): void
}

function setup() {
  const states = new Map<string, Ref>()
  const token = ref('test-session-one')
  const user = ref({ email: 'revisor@example.test' })
  const requests: Request[] = []
  const transport = (url: string, options?: RedistributionFetchOptions) => new Promise((resolve, reject) => {
    requests.push({ url, options, resolve, reject })
  })
  const globals = {
    computed,
    watch,
    useRuntimeConfig: () => ({ public: { useMocks: false } }),
    useAuth: () => ({ token, user }),
    useApi: () => transport,
    useState: <T>(key: string, init: () => T): Ref<T> => {
      if (!states.has(key)) states.set(key, ref(init()))
      return states.get(key) as Ref<T>
    }
  }
  Object.assign(globalThis, globals)
  const scope = effectScope()
  const api = scope.run(useRedistribution)!
  return { api, requests, token, stop: () => scope.stop() }
}

const RUN_ID = '20000000-0000-4000-8000-000000000001'
const SUGGESTION_ID = '10000000-0000-4000-8000-000000000001'

async function loadInitial(harness: ReturnType<typeof setup>) {
  const reading = harness.api.loadSuggestions()
  harness.requests.at(-1)!.resolve([suggestionFixture()])
  await reading
}

describe('Estado real do composable: respostas tardias e isolamento de sessão', () => {
  it('mantém a consulta mais recente quando respostas chegam fora de ordem', async () => {
    const h = setup()
    try {
      const pending = h.api.loadSuggestions(0)
      const accepted = h.api.loadSuggestions(1)
      h.requests[1]!.resolve([suggestionFixture({ status: 1 })])
      await accepted
      h.requests[0]!.resolve([suggestionFixture({ status: 0 })])
      await pending
      assert.equal(h.api.selectedStatus.value, 1)
      assert.equal(h.api.suggestions.value[0]?.status, 1)
      assert.equal(h.api.loading.value, false)
    } finally { h.stop() }
  })

  it('descarta respostas da sessão anterior depois de logout/login', async () => {
    const h = setup()
    try {
      const reading = h.api.loadSuggestions()
      h.token.value = 'test-session-two'
      h.requests[0]!.resolve([suggestionFixture()])
      await reading
      assert.deepEqual(h.api.suggestions.value, [])
      assert.equal(h.api.currentRun.value, null)
      assert.equal(h.api.loading.value, false)
    } finally { h.stop() }
  })

  it('uma leitura iniciada antes de aceitar não restaura uma sugestão pendente antiga', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const reading = h.api.loadSuggestions()
      const deciding = h.api.acceptSuggestion(SUGGESTION_ID)
      h.requests[2]!.resolve(suggestionFixture({ status: 1 }))
      await deciding
      h.requests[1]!.resolve([suggestionFixture({ status: 0 })])
      await reading
      assert.equal(h.api.suggestions.value[0]?.status, 1)
      assert.equal(h.api.decidingId.value, null)
    } finally { h.stop() }
  })

  it('uma leitura iniciada durante o aceite não sobrescreve o resultado confirmado', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const deciding = h.api.acceptSuggestion(SUGGESTION_ID)
      const reading = h.api.loadSuggestions()
      h.requests[1]!.resolve(suggestionFixture({ status: 1 }))
      await deciding
      h.requests[2]!.resolve([suggestionFixture({ status: 0 })])
      await reading
      assert.equal(h.api.suggestions.value[0]?.status, 1)
      assert.equal(h.api.loading.value, false)
    } finally { h.stop() }
  })

  it('nova consulta com erro não apresenta linhas do filtro anterior', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const reading = h.api.loadSuggestions(1)
      h.requests[1]!.reject({ statusCode: 503 })
      await reading
      assert.equal(h.api.selectedStatus.value, 1)
      assert.deepEqual(h.api.suggestions.value, [])
      assert.ok(h.api.error.value)
    } finally { h.stop() }
  })

  it('uma decisão concluída na sessão antiga não contamina a conta atual', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const deciding = h.api.acceptSuggestion(SUGGESTION_ID)
      h.token.value = 'test-session-two'
      h.requests[1]!.resolve(suggestionFixture({ status: 1 }))
      await assert.rejects(deciding, (error: unknown) => (error as { status?: number }).status === 401)
      assert.deepEqual(h.api.suggestions.value, [])
      assert.equal(h.api.decidingId.value, null)
      assert.equal(h.api.error.value, null)
    } finally { h.stop() }
  })
})

describe('Estado real do composable: operações e falhas independentes', () => {
  it('bloqueia duplo envio de decisão antes da segunda requisição', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const deciding = h.api.acceptSuggestion(SUGGESTION_ID)
      await assert.rejects(h.api.acceptSuggestion(SUGGESTION_ID), (error: unknown) => (error as { status?: number }).status === 409)
      assert.equal(h.requests.length, 2)
      h.requests[1]!.resolve(suggestionFixture({ status: 1 }))
      await deciding
    } finally { h.stop() }
  })

  it('impede geração simultânea a uma decisão de estoque', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const deciding = h.api.acceptSuggestion(SUGGESTION_ID)
      await assert.rejects(h.api.generateRun({}), (error: unknown) => (error as { status?: number }).status === 409)
      assert.equal(h.requests.length, 2)
      h.requests[1]!.resolve(suggestionFixture({ status: 1 }))
      await deciding
    } finally { h.stop() }
  })

  it('falha no modelo não apaga sugestões que continuam consultáveis', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const reading = h.api.loadModel()
      h.requests[1]!.reject({ statusCode: 503 })
      await reading
      assert.equal(h.api.suggestions.value.length, 1)
      assert.equal(h.api.error.value, null)
      assert.match(h.api.modelError.value || '', /indisponível/i)
    } finally { h.stop() }
  })

  it('catálogo parcialmente indisponível preserva nomes das fontes que responderam', async () => {
    const h = setup()
    try {
      const reading = h.api.loadCatalogs()
      h.requests[0]!.resolve([{ id: 'medicine', name: 'Exemplo', dosage: '20 mg', unit: 'caixa' }])
      h.requests[1]!.reject({ statusCode: 503 })
      h.requests[2]!.resolve([{ id: 'unit', name: 'UBS de exemplo' }])
      await reading
      assert.equal(h.api.medicines.value.length, 1)
      assert.equal(h.api.healthUnits.value.length, 1)
      assert.match(h.api.catalogWarning.value || '', /identificadores/i)
    } finally { h.stop() }
  })

  it('conserva a geração confirmada mesmo que uma atualização posterior falhe', async () => {
    const h = setup()
    try {
      const generating = h.api.generateRun({})
      h.requests[0]!.resolve(runFixture())
      await generating
      const reading = h.api.loadSuggestions(undefined, RUN_ID)
      h.requests[1]!.reject({ statusCode: 503 })
      await reading
      assert.equal(h.api.currentRun.value?.id, RUN_ID)
      assert.equal(h.api.suggestions.value.length, 1)
      assert.equal(h.api.generating.value, false)
      assert.ok(h.api.error.value)
    } finally { h.stop() }
  })
})


describe('Reconciliação obrigatória e consulta atômica de execução', () => {
  it('bloqueia nova mutação após resultado incerto até reconciliar a consulta global', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const deciding = h.api.acceptSuggestion(SUGGESTION_ID)
      h.requests[1]!.reject(new Error('fetch failed'))
      await assert.rejects(deciding, (error: unknown) => (error as { uncertainResult?: boolean }).uncertainResult === true)
      assert.equal(h.api.needsReconciliation.value, true)
      await assert.rejects(h.api.acceptSuggestion(SUGGESTION_ID))
      await assert.rejects(h.api.generateRun({}))
      assert.equal(h.requests.length, 2)

      const failedReconciliation = h.api.reconcile()
      h.requests[2]!.reject({ statusCode: 503 })
      assert.equal(await failedReconciliation, false)
      assert.equal(h.api.needsReconciliation.value, true)

      // A successful filtered read still cannot establish the outcome of an unknown mutation.
      const partialRead = h.api.loadSuggestions(0, RUN_ID)
      h.requests[3]!.resolve([])
      await partialRead
      assert.equal(h.api.needsReconciliation.value, true)

      const reconciliation = h.api.reconcile()
      assert.deepEqual(h.requests[4]!.options?.query, { take: 500 })
      h.requests[4]!.resolve([suggestionFixture({ status: 1 })])
      assert.equal(await reconciliation, true)
      assert.equal(h.api.needsReconciliation.value, false)
      assert.equal(h.api.selectedStatus.value, undefined)
      assert.equal(h.api.selectedRunId.value, undefined)
      assert.equal(h.api.currentRun.value, null)
      assert.equal(h.api.suggestions.value[0]?.status, 1)
    } finally { h.stop() }
  })

  it('falha ao consultar outra execução não deixa sugestões da consulta anterior', async () => {
    const h = setup()
    try {
      await loadInitial(h)
      const missingRun = '20000000-0000-4000-8000-000000000099'
      const reading = h.api.loadRun(missingRun)
      h.requests[1]!.reject({ statusCode: 404 })
      assert.equal(await reading, null)
      assert.deepEqual(h.api.suggestions.value, [])
      assert.equal(h.api.currentRun.value, null)
      assert.ok(h.api.error.value)
    } finally { h.stop() }
  })

  it('não mistura metadados novos com sugestões antigas quando a segunda leitura falha', async () => {
    const h = setup()
    try {
      const initial = h.api.loadSuggestions(0)
      h.requests[0]!.resolve([suggestionFixture()])
      await initial
      const otherRun = '20000000-0000-4000-8000-000000000002'
      const reading = h.api.loadRun(otherRun)
      h.requests[1]!.resolve(runFixture({ id: otherRun, suggestions: [suggestionFixture({ runId: otherRun })] }))
      await nextTurn()
      assert.equal(h.requests[2]!.url, '/api/redistribution/suggestions')
      assert.deepEqual(h.requests[2]!.options?.query, { take: 500, status: 0, runId: otherRun })
      assert.notEqual(h.api.currentRun.value?.id, otherRun)
      h.requests[2]!.reject({ statusCode: 503 })
      assert.equal(await reading, null)
      assert.deepEqual(h.api.suggestions.value, [])
      assert.equal(h.api.currentRun.value, null)
    } finally { h.stop() }
  })
})
