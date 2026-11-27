import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createRedistributionService,
  normalizeRun,
  normalizeSuggestion,
  type RedistributionFetchOptions,
  type RedistributionTransport
} from '../app/services/redistribution.ts'
import { canDecideSuggestion, redistributionError } from '../app/utils/redistribution.ts'
import { modelFixture, runFixture, suggestionFixture } from './fixtures/redistribution.ts'

const RUN_ID = '20000000-0000-4000-8000-000000000001'
const SUGGESTION_ID = '10000000-0000-4000-8000-000000000001'

function recordingService(response: unknown) {
  const calls: Array<{ url: string; options?: RedistributionFetchOptions }> = []
  const transport: RedistributionTransport = async <T>(url: string, options?: RedistributionFetchOptions) => {
    calls.push({ url, options })
    return structuredClone(response) as T
  }
  return { service: createRedistributionService(transport), calls }
}

describe('Transporte: contrato da API .NET e política contra repetição', () => {
  it('consulta pendentes no servidor preservando status=0 e limite máximo 500', async () => {
    const { service, calls } = recordingService([suggestionFixture()])
    const result = await service.getSuggestions(0, RUN_ID)
    assert.equal(result[0]?.status, 0)
    assert.equal(calls[0]?.url, '/api/redistribution/suggestions')
    assert.deepEqual(calls[0]?.options?.query, { take: 500, status: 0, runId: RUN_ID })
  })

  it('omite filtros não selecionados, sem criar histórico ou paginação inexistente', async () => {
    const { service, calls } = recordingService([])
    assert.deepEqual(await service.getSuggestions(), [])
    assert.deepEqual(calls[0]?.options?.query, { take: 500 })
  })

  it('gera execução síncrona com o payload validado e sem retry automático', async () => {
    const { service, calls } = recordingService(runFixture())
    const run = await service.generateRun({ asOf: '2026-10-26', leadTimeDays: 0 })
    assert.equal(run.id, RUN_ID)
    assert.equal(calls[0]?.url, '/api/redistribution/runs')
    assert.equal(calls[0]?.options?.method, 'POST')
    assert.deepEqual(calls[0]?.options?.body, { asOf: '2026-10-26', leadTimeDays: 0 })
    assert.equal(calls[0]?.options?.retry, 0)
    assert.ok((calls[0]?.options?.timeout || 0) > 60000)
  })

  it('envia {} para usar os padrões do serviço, sem impor a data atual', async () => {
    const { service, calls } = recordingService(runFixture())
    await service.generateRun({})
    assert.deepEqual(calls[0]?.options?.body, {})
  })

  it('aceita pelo endpoint transacional e recebe o estado confirmado', async () => {
    const { service, calls } = recordingService(suggestionFixture({ status: 1 }))
    const result = await service.acceptSuggestion(SUGGESTION_ID)
    assert.equal(result.status, 1)
    assert.equal(calls[0]?.url, `/api/redistribution/suggestions/${SUGGESTION_ID}/accept`)
    assert.equal(calls[0]?.options?.method, 'POST')
    assert.equal(calls[0]?.options?.retry, 0)
    assert.equal(calls.length, 1)
  })

  it('recusa com reason camelCase já aparado e sem retry automático', async () => {
    const { service, calls } = recordingService(suggestionFixture({ status: 2 }))
    const result = await service.rejectSuggestion(SUGGESTION_ID, '  Sem veículo disponível  ')
    assert.equal(result.status, 2)
    assert.equal(calls[0]?.url, `/api/redistribution/suggestions/${SUGGESTION_ID}/reject`)
    assert.equal(calls[0]?.options?.method, 'POST')
    assert.deepEqual(calls[0]?.options?.body, { reason: 'Sem veículo disponível' })
    assert.equal(calls[0]?.options?.retry, 0)
  })

  it('rejeita parâmetros inválidos antes de enviar qualquer requisição', async () => {
    const { service, calls } = recordingService(null)
    const invalid = (error: unknown) => (error as { status?: number }).status === 400
    await assert.rejects(service.generateRun({ minTransferQty: 0 }), invalid)
    await assert.rejects(service.rejectSuggestion(SUGGESTION_ID, '  a  '), invalid)
    await assert.rejects(service.acceptSuggestion('../../other-endpoint'), invalid)
    await assert.rejects(service.getRun('invalid-id'), invalid)
    await assert.rejects(service.getSuggestions(99), invalid)
    assert.equal(calls.length, 0)
  })

  it('consulta execução e modelo nos endpoints publicados', async () => {
    const runService = recordingService(runFixture())
    assert.equal((await runService.service.getRun(RUN_ID)).id, RUN_ID)
    assert.equal(runService.calls[0]?.url, `/api/redistribution/runs/${RUN_ID}`)
    const modelService = recordingService(modelFixture())
    const model = await modelService.service.getModel()
    assert.equal(model.coverageQ90, null)
    assert.equal(modelService.calls[0]?.url, '/api/redistribution/model')
  })
})

describe('Respostas inesperadas não autorizam movimentações', () => {
  it('mantém status desconhecido sem tratá-lo como Pending', () => {
    const suggestion = normalizeSuggestion(suggestionFixture({ status: 99 }))
    assert.equal(suggestion.status, null)
    assert.equal(canDecideSuggestion(suggestion), false)
  })

  it('bloqueia quantidade inválida, local desconhecido e auto transferência', () => {
    for (const overrides of [
      { quantity: -1 }, { quantity: 0 }, { quantity: 1.5 },
      { fromLocationKind: 99 }, { toLocationKind: 99 },
      { id: 'invalid' },
      { toLocationId: suggestionFixture().fromLocationId, toLocationKind: 0 }
    ]) {
      assert.equal(canDecideSuggestion(normalizeSuggestion(suggestionFixture(overrides))), false)
    }
  })

  it('não converte campos numéricos ausentes em zero', () => {
    assert.throws(() => normalizeSuggestion(suggestionFixture({ quantity: undefined })))
    assert.throws(() => normalizeRun(runFixture({ unitsAtRisk: undefined })))
  })

  it('sinaliza resultado incerto se uma mutação recebe resposta fora do contrato', async () => {
    const { service } = recordingService(runFixture({ warnings: 'not-an-array' }))
    await assert.rejects(service.generateRun({}), (error: unknown) => {
      const result = redistributionError(error, true)
      assert.equal(result.uncertainResult, true)
      return true
    })
  })
})

describe('Erros operacionais que exigem reconciliação', () => {
  it('preserva a razão de conflito do backend sem autorizar nova tentativa cega', () => {
    const error = redistributionError({ statusCode: 409, data: { detail: 'Saldo insuficiente na origem.' } }, true)
    assert.equal(error.status, 409)
    assert.match(error.message, /Saldo insuficiente/)
    assert.equal(error.uncertainResult, false)
  })

  it('apresenta erro de validação de campo em vez do título genérico', () => {
    const error = redistributionError({ statusCode: 400, data: {
      title: 'One or more validation errors occurred.',
      errors: { Reason: ['Informe um motivo entre 3 e 500 caracteres.'] }
    } })
    assert.match(error.message, /3 e 500/)
    assert.doesNotMatch(error.message, /One or more/)
  })

  it('diferencia indisponibilidade do modelo de ausência de sugestões', () => {
    const error = redistributionError({ statusCode: 503 })
    assert.equal(error.status, 503)
    assert.match(error.message, /indisponível/i)
    assert.doesNotMatch(error.message, /nenhuma sugestão/i)
  })

  it('sinaliza resultado incerto após timeout/rede/erro de gateway em mutações', () => {
    for (const cause of [new Error('fetch failed'), { name: 'TimeoutError' }, { statusCode: 504 }]) {
      const error = redistributionError(cause, true)
      assert.equal(error.uncertainResult, true)
      assert.match(error.message, /atualize.*antes de tentar novamente/i)
    }
  })

  it('não apresenta uma leitura com falha como uma transferência executada', () => {
    assert.equal(redistributionError(new Error('fetch failed'), false).uncertainResult, false)
    assert.equal(redistributionError({ statusCode: 401 }).status, 401)
    assert.match(redistributionError({ statusCode: 401 }).message, /sessão expirou/i)
  })
})
