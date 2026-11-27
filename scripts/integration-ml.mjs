import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { computed, ref } from 'vue'
import { createFetch } from 'ofetch'

let sourceHooks

/** Load the real frontend sources with the same client flags/aliases Nuxt supplies. */
function prepareSourceImports() {
  if (sourceHooks) return
  const appUrl = new URL('../app/', import.meta.url).href
  sourceHooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      let target = specifier
      if (target.startsWith('~/')) target = new URL(target.slice(2), appUrl).href
      const relative = target.startsWith('./') || target.startsWith('../')
      const resolved = relative ? new URL(target, context.parentURL).href : target
      if (resolved.startsWith(appUrl) && !extname(new URL(resolved).pathname)) target = `${resolved}.ts`
      return nextResolve(target, context)
    },
    load(url, context, nextLoad) {
      if (url === `${appUrl}mocks/users.json`) {
        return { format: 'module', shortCircuit: true, source: `export default ${readFileSync(new URL(url), 'utf8')};` }
      }
      const loaded = nextLoad(url, context)
      if (!url.startsWith(appUrl) || !loaded.source) return loaded
      return {
        ...loaded,
        source: String(loaded.source)
          .replaceAll('import.meta.server', 'false')
          .replaceAll('import.meta.client', 'true')
      }
    }
  })
}

/**
 * Only Nuxt's state/cookie/router context is simulated. Authentication, useApi,
 * normalization and all HTTP calls use the application sources and real ofetch.
 * This is an HTTP integration harness, not a browser/visual test.
 */
export async function createSourceClient({ frontendUrl, apiProxyTarget, onResponse } = {}) {
  prepareSourceImports()
  const states = new Map()
  const cookies = new Map()
  const navigations = []
  const baseURL = frontendUrl.replace(/\/+$/, '')
  const transport = createFetch({
    fetch: async (input, init) => {
      const response = await fetch(input, init)
      onResponse?.({ method: init?.method || 'GET', path: new URL(String(input)).pathname, status: response.status })
      return response
    }
  })
  Object.assign(globalThis, {
    computed,
    ref,
    $fetch: transport,
    useRuntimeConfig: () => ({ apiProxyTarget, public: { apiBaseUrl: baseURL, useMocks: false } }),
    useCookie: (name, options) => {
      if (!cookies.has(name)) cookies.set(name, ref(options?.default?.() ?? null))
      return cookies.get(name)
    },
    useState: (name, init) => {
      if (!states.has(name)) states.set(name, ref(init()))
      return states.get(name)
    },
    useRouter: () => ({ push: path => { navigations.push(path); return Promise.resolve() } })
  })
  const [{ useAuth }, { useApi }, { createRedistributionService }] = await Promise.all([
    import('../app/composables/useAuth.ts'),
    import('../app/composables/useApi.ts'),
    import('../app/services/redistribution.ts')
  ])
  const auth = useAuth()
  const api = useApi()
  return { auth, api, service: createRedistributionService(api), states, cookies, navigations }
}

function statusOf(error) { return error?.statusCode ?? error?.status ?? error?.response?.status }
const samePlace = (stock, kind, id) => kind === 0 ? stock.pharmacyId === id : stock.healthUnitId === id
const quantityAt = (stocks, batchId, kind, id) => stocks
  .filter(stock => stock.batchId === batchId && samePlace(stock, kind, id))
  .reduce((sum, stock) => sum + stock.quantity, 0)
const stockSnapshot = stocks => stocks.map(stock => [stock.id, stock.quantity]).sort(([a], [b]) => a.localeCompare(b))

async function runIntegration() {
  const env = process.env
  assert.equal(env.ML_INTEGRATION_DISPOSABLE, 'true', 'Defina ML_INTEGRATION_DISPOSABLE=true somente para uma base de teste descartável. O teste executa remanejamentos reais nessa base.')
  assert.ok(env.ML_INTEGRATION_FRONTEND_URL, 'Informe ML_INTEGRATION_FRONTEND_URL: origem HTTP do Nuxt com mocks desativados.')
  assert.ok(env.ML_INTEGRATION_EMAIL && env.ML_INTEGRATION_PASSWORD, 'Informe ML_INTEGRATION_EMAIL e ML_INTEGRATION_PASSWORD de um usuário da base de teste.')
  const origin = new URL(env.ML_INTEGRATION_FRONTEND_URL)
  assert.ok(['http:', 'https:'].includes(origin.protocol) && !origin.username && !origin.password && !origin.search && !origin.hash && origin.pathname === '/', 'Use somente a origem do frontend, sem credenciais, query ou caminho.')
  const frontendUrl = origin.origin
  const checks = []
  const http = []
  const record = name => { checks.push(name); console.log(`OK ${name}`) }

  const page = await fetch(`${frontendUrl}/login`)
  assert.equal(page.status, 200, 'A página de login do Nuxt deve responder 200.')
  const html = await page.text()
  assert.match(html, /\buseMocks["']?\s*:\s*false\b/, 'O runtime público da origem deve conter useMocks=false. A demonstração não comprova integração.')
  assert.match(html, /\bapiBaseUrl["']?\s*:\s*["']\/["']/, 'Configure NUXT_PUBLIC_API_BASE_URL=/ para testar o proxy real do Nuxt.')
  record('Origem Nuxt em modo real e proxy de mesma origem')

  const anonymous = await fetch(`${frontendUrl}/api/redistribution/suggestions?take=1`)
  assert.equal(anonymous.status, 401, 'Redistribution deve exigir JWT também através do proxy.')
  record('GET sem JWT retorna 401 através do proxy')

  const client = await createSourceClient({ frontendUrl, onResponse: entry => http.push(entry) })
  await client.auth.login(env.ML_INTEGRATION_EMAIL, env.ML_INTEGRATION_PASSWORD)
  assert.ok(client.auth.token.value && client.auth.user.value?.id)
  assert.ok(['Admin', 'Manager', 'Operator'].includes(client.auth.user.value.role))
  const role = client.auth.user.value.role
  // The API validates this token on the requests below. Decoding only checks
  // that the UI preserved the authenticated role instead of falling back.
  let claims
  try {
    claims = JSON.parse(Buffer.from(client.auth.token.value.split('.')[1], 'base64url').toString('utf8'))
  } catch {
    throw new Error('O login deve devolver um JWT com payload JSON válido.')
  }
  const jwtRole = claims.role ?? claims['http://schemas.microsoft.com/ws/2008/06/identity/claims/role']
  assert.ok(['Admin', 'Manager', 'Operator'].includes(jwtRole), 'O JWT deve conter um dos perfis atuais do backend.')
  assert.equal(role, jwtRole, 'useAuth deve preservar o perfil do JWT e do cadastro de usuário.')
  record('Login real, perfil igual ao JWT e consulta do usuário pelo useAuth; token reutilizado pelo useApi')

  const model = await client.service.getModel()
  assert.ok(model.modelVersion && model.seriesCount > 0 && model.weeksOfHistory > 0)
  const [medicines, batches, units, initialSuggestions] = await Promise.all([
    client.service.getMedicines(), client.service.getBatches(), client.service.getHealthUnits(), client.service.getSuggestions()
  ])
  assert.ok(medicines.length && batches.length && units.length, 'A base de teste precisa conter catálogos sincronizados com o ML.')
  assert.ok(Array.isArray(initialSuggestions))
  record('GET modelo, sugestões e catálogos pelo serviço do frontend')

  const request = env.ML_INTEGRATION_AS_OF ? { asOf: env.ML_INTEGRATION_AS_OF } : {}
  const run = await client.service.generateRun(request)
  assert.equal(run.status, 0)
  assert.ok(run.modelVersion)
  assert.ok(run.suggestions.length >= 2, 'A inferência real precisa retornar pelo menos duas sugestões para comprovar aceite e recusa; prepare dados/modelo adequados, sem fabricar recomendações.')
  record('POST geração devolve execução e sugestões da inferência real')

  const persistedRun = await client.service.getRun(run.id)
  const pending = await client.service.getSuggestions(0, run.id)
  assert.equal(persistedRun.id, run.id)
  assert.ok(pending.length >= 2 && pending.every(item => item.status === 0 && item.runId === run.id))
  const [suggestion, rejection] = pending
  assert.ok(medicines.some(item => item.id === suggestion.medicineId))
  assert.ok(batches.some(item => item.id === suggestion.batchId))
  record('Execução persistida e filtro status=0/runId confirmados')

  const before = await client.api('/api/stocks')
  const movementsBefore = await client.api('/api/stockMovements', { query: { page: 1, pageSize: 200 } })
  assert.ok(Array.isArray(movementsBefore.items), 'O backend atual deve devolver movimentações paginadas.')
  const originBefore = quantityAt(before, suggestion.batchId, suggestion.fromLocationKind, suggestion.fromLocationId)
  const destinationBefore = quantityAt(before, suggestion.batchId, suggestion.toLocationKind, suggestion.toLocationId)
  assert.ok(originBefore >= suggestion.quantity, 'A origem da recomendação precisa ter o saldo informado pelo backend.')
  const accepted = await client.service.acceptSuggestion(suggestion.id)
  assert.equal(accepted.status, 1)
  assert.ok(accepted.decidedAt && accepted.decidedBy)
  const after = await client.api('/api/stocks')
  const originAfter = quantityAt(after, suggestion.batchId, suggestion.fromLocationKind, suggestion.fromLocationId)
  const destinationAfter = quantityAt(after, suggestion.batchId, suggestion.toLocationKind, suggestion.toLocationId)
  assert.equal(originAfter, originBefore - suggestion.quantity)
  assert.equal(destinationAfter, destinationBefore + suggestion.quantity)

  const movementsAfter = await client.api('/api/stockMovements', { query: { page: 1, pageSize: 200 } })
  const oldIds = new Set(movementsBefore.items.map(item => item.id))
  const pair = movementsAfter.items.filter(item => !oldIds.has(item.id) && item.batchId === suggestion.batchId && item.medicineId === suggestion.medicineId && item.quantity === suggestion.quantity && [2, 3].includes(item.type))
  assert.equal(movementsAfter.totalItems, movementsBefore.totalItems + 2)
  assert.equal(pair.length, 2)
  assert.deepEqual(pair.map(item => item.type).sort(), [2, 3])
  assert.ok(pair.every(item => Number.isFinite(Date.parse(item.occurredAt))))
  const outgoing = pair.find(item => item.type === 3)
  const incoming = pair.find(item => item.type === 2)
  assert.notEqual(outgoing.stockId, incoming.stockId, 'Origem e destino devem ser estoques distintos.')
  const sourceBefore = before.find(stock => stock.id === outgoing.stockId)
  const sourceAfter = after.find(stock => stock.id === outgoing.stockId)
  const receiverBefore = before.find(stock => stock.id === incoming.stockId)
  const receiverAfter = after.find(stock => stock.id === incoming.stockId)
  const matchesSuggestion = (stock, kind, id) => stock?.batchId === suggestion.batchId && samePlace(stock, kind, id)
  assert.ok(matchesSuggestion(sourceBefore, suggestion.fromLocationKind, suggestion.fromLocationId), 'TransferOut deve referenciar o estoque do lote na origem da sugestão.')
  assert.ok(matchesSuggestion(sourceAfter, suggestion.fromLocationKind, suggestion.fromLocationId), 'O estoque debitado deve continuar no lote e local de origem.')
  assert.ok(matchesSuggestion(receiverAfter, suggestion.toLocationKind, suggestion.toLocationId), 'TransferIn deve referenciar o estoque do lote no destino da sugestão.')
  if (receiverBefore) assert.ok(matchesSuggestion(receiverBefore, suggestion.toLocationKind, suggestion.toLocationId), 'O estoque de destino existente deve manter seu lote e local.')
  assert.equal(sourceAfter.quantity, sourceBefore.quantity - suggestion.quantity)
  assert.equal(receiverAfter.quantity, (receiverBefore?.quantity ?? 0) + suggestion.quantity)
  const unaffected = stocks => stocks.filter(stock => stock.id !== outgoing.stockId && stock.id !== incoming.stockId)
  assert.deepEqual(stockSnapshot(unaffected(after)), stockSnapshot(unaffected(before)), 'O aceite deve alterar somente os dois estoques referenciados pelos movimentos.')
  if (env.ML_INTEGRATION_EXPECT_TRANSFER_ID !== 'false') {
    assert.ok(pair[0].transferId, 'Aplique a correção backend de correlação dos movimentos; ou explicite EXPECT_TRANSFER_ID=false ao avaliar uma versão anterior.')
    assert.equal(pair[0].transferId, pair[1].transferId)
    assert.equal(pair[0].occurredAt, pair[1].occurredAt)
  }
  record('Aceite debita origem, credita destino e vincula TransferOut + TransferIn aos dois estoques, sem outros débitos ou créditos')
  if (env.ML_INTEGRATION_EXPECT_TRANSFER_ID !== 'false') record('Par de movimentações correlacionado por transferId e occurredAt comuns')

  await assert.rejects(client.service.acceptSuggestion(suggestion.id), error => statusOf(error) === 409)
  const afterDuplicate = await client.api('/api/stocks')
  const movementsAfterDuplicate = await client.api('/api/stockMovements', { query: { page: 1, pageSize: 200 } })
  assert.deepEqual(stockSnapshot(afterDuplicate), stockSnapshot(after))
  assert.equal(movementsAfterDuplicate.totalItems, movementsAfter.totalItems)
  record('Segundo aceite retorna 409 sem outro débito ou novos movimentos')

  const rejected = await client.service.rejectSuggestion(rejection.id, '  Transporte indisponível nesta homologação automatizada.  ')
  assert.equal(rejected.status, 2)
  assert.equal(rejected.rejectionReason, 'Transporte indisponível nesta homologação automatizada.')
  assert.ok(rejected.decidedAt && rejected.decidedBy)
  assert.deepEqual(stockSnapshot(await client.api('/api/stocks')), stockSnapshot(afterDuplicate))
  const movementsAfterReject = await client.api('/api/stockMovements', { query: { page: 1, pageSize: 200 } })
  assert.equal(movementsAfterReject.totalItems, movementsAfter.totalItems)
  const [acceptedList, rejectedList, updatedRun] = await Promise.all([
    client.service.getSuggestions(1, run.id), client.service.getSuggestions(2, run.id), client.service.getRun(run.id)
  ])
  assert.ok(acceptedList.some(item => item.id === suggestion.id))
  assert.ok(rejectedList.some(item => item.id === rejection.id))
  assert.equal(updatedRun.suggestions.find(item => item.id === suggestion.id)?.status, 1)
  assert.equal(updatedRun.suggestions.find(item => item.id === rejection.id)?.status, 2)
  record('Recusa persiste motivo sem alterar estoque; leituras refletem ambas decisões')

  client.auth.token.value = 'invalid-integration-test-token'
  await assert.rejects(client.service.getSuggestions(), error => statusOf(error) === 401)
  assert.equal(client.auth.token.value, '')
  assert.equal(client.auth.user.value, null)
  assert.equal(client.cookies.get('auth_token').value, null)
  assert.equal(client.navigations.at(-1), '/login')
  record('JWT inválido retorna 401 e useApi limpa sessão e solicita login')

  const report = {
    checkedAt: new Date().toISOString(), frontendOrigin: frontendUrl, mode: 'real-http-disposable-database',
    clientCode: ['useAuth', 'useApi', 'createRedistributionService'],
    role, jwtRole, modelVersion: model.modelVersion, servingTier: model.servingTier,
    asOf: run.asOf, runId: run.id, suggestionCount: run.suggestions.length,
    acceptedSuggestionId: suggestion.id, rejectedSuggestionId: rejection.id,
    transferId: pair[0].transferId ?? null, quantityTransferred: suggestion.quantity,
    stockEvidence: {
      medicineId: suggestion.medicineId,
      medicineName: medicines.find(item => item.id === suggestion.medicineId).name,
      batchId: suggestion.batchId,
      batchNumber: batches.find(item => item.id === suggestion.batchId).batchNumber,
      origin: {
        locationKind: suggestion.fromLocationKind, locationId: suggestion.fromLocationId,
        locationName: suggestion.fromLocationKind === 1 ? units.find(item => item.id === suggestion.fromLocationId)?.name ?? null : null,
        stockId: outgoing.stockId, quantityBefore: originBefore, quantityAfter: originAfter,
        stockQuantityBefore: sourceBefore.quantity, stockQuantityAfter: sourceAfter.quantity
      },
      destination: {
        locationKind: suggestion.toLocationKind, locationId: suggestion.toLocationId,
        locationName: suggestion.toLocationKind === 1 ? units.find(item => item.id === suggestion.toLocationId)?.name ?? null : null,
        stockId: incoming.stockId, quantityBefore: destinationBefore, quantityAfter: destinationAfter,
        stockQuantityBefore: receiverBefore?.quantity ?? 0, stockQuantityAfter: receiverAfter.quantity
      },
      movements: [outgoing, incoming].map(({ id, stockId, type, quantity, occurredAt, transferId }) => ({ id, stockId, type, quantity, occurredAt, transferId })),
      otherStocksUnchanged: true
    },
    checks, http, limitations: ['Não é teste visual/browser.', 'A base é descartável e os dados de estoque são sintéticos.']
  }
  if (env.ML_INTEGRATION_REPORT_PATH) writeFileSync(env.ML_INTEGRATION_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`)
  console.log(`Integração concluída: ${checks.length} verificações aprovadas; ${http.length} respostas HTTP registradas sem headers, tokens ou senhas.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runIntegration().catch(error => {
    const password = process.env.ML_INTEGRATION_PASSWORD
    let message = error instanceof Error ? error.message : 'Falha de integração.'
    if (password) message = message.split(password).join('[redacted]')
    console.error(`Integração NÃO aprovada: ${message}`)
    process.exitCode = 1
  })
}
