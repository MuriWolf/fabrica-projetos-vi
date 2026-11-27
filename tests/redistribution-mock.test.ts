import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRedistributionMock, createRedistributionMockState, MOCK_AS_OF } from '../app/mocks/redistribution.ts'

function setup() {
  return createRedistributionMock(createRedistributionMockState(), 'revisor@example.test')
}

function hasStatus(expected: number) {
  return (error: unknown) => (error as { status?: number }).status === expected
}

describe('Demonstração com o mesmo ciclo de decisão da API', () => {
  it('usa referência histórica explícita e informa que é uma simulação', async () => {
    const service = setup()
    const suggestions = await service.getSuggestions(0)
    assert.ok(suggestions.length >= 3)
    const run = await service.getRun(suggestions[0]!.runId)
    assert.equal(run.asOf, MOCK_AS_OF)
    assert.match(run.warnings.join(' '), /fictícias|demonstração/i)
    assert.equal(suggestions[0]!.daysToExpiry, 24)
  })

  it('registra decisão e motivo aparado somente após sucesso', async () => {
    const service = setup()
    const [first, second] = await service.getSuggestions(0)
    const accepted = await service.acceptSuggestion(first!.id)
    assert.equal(accepted.status, 1)
    assert.equal(accepted.decidedBy, 'revisor@example.test')
    assert.ok(accepted.decidedAt)
    assert.equal(accepted.rejectionReason, null)
    const rejected = await service.rejectSuggestion(second!.id, '  Sem veículo disponível  ')
    assert.equal(rejected.status, 2)
    assert.equal(rejected.rejectionReason, 'Sem veículo disponível')
  })

  it('não permite decisão repetida nem altera uma decisão já registrada', async () => {
    const service = setup()
    const [first] = await service.getSuggestions(0)
    await service.acceptSuggestion(first!.id)
    await assert.rejects(service.acceptSuggestion(first!.id), hasStatus(409))
    await assert.rejects(service.rejectSuggestion(first!.id, 'Mudança de decisão'), hasStatus(409))
    assert.equal((await service.getSuggestions(1)).length, 1)
    assert.equal((await service.getSuggestions(2)).length, 0)
  })

  it('recusa inválida não altera a sugestão pendente', async () => {
    const service = setup()
    const [first] = await service.getSuggestions(0)
    await assert.rejects(service.rejectSuggestion(first!.id, ' x '), hasStatus(400))
    assert.ok((await service.getSuggestions(0)).some(suggestion => suggestion.id === first!.id))
  })

  it('nova execução substitui pendentes anteriores e preserva decisões tomadas', async () => {
    const service = setup()
    const [accepted, rejected, pending] = await service.getSuggestions(0)
    await service.acceptSuggestion(accepted!.id)
    await service.rejectSuggestion(rejected!.id, 'Destino indisponível')
    const next = await service.generateRun({})
    const previous = await service.getRun(pending!.runId)
    assert.equal(previous.suggestions.find(suggestion => suggestion.id === accepted!.id)?.status, 1)
    assert.equal(previous.suggestions.find(suggestion => suggestion.id === rejected!.id)?.status, 2)
    assert.equal(previous.suggestions.find(suggestion => suggestion.id === pending!.id)?.status, 3)
    assert.ok(next.suggestions.every(suggestion => suggestion.status === 0))
    await assert.rejects(service.acceptSuggestion(pending!.id), hasStatus(409))
  })

  it('uma análise sem recomendações também substitui as pendentes antigas', async () => {
    const service = setup()
    const previous = await service.getSuggestions(0)
    const run = await service.generateRun({ minTransferQty: 100000 })
    assert.deepEqual(run.suggestions, [])
    assert.equal(run.unitsRescued, 0)
    assert.deepEqual(await service.getSuggestions(0), [])
    assert.equal((await service.getSuggestions(3)).length, previous.length)
  })

  it('duas gerações concorrentes produzem uma execução e um conflito', async () => {
    const service = setup()
    const results = await Promise.allSettled([service.generateRun({}), service.generateRun({})])
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
    const rejected = results.find(result => result.status === 'rejected')
    assert.ok(rejected && rejected.status === 'rejected')
    assert.equal(rejected.reason.status, 409)
  })

  it('duas decisões concorrentes não executam duas vezes a mesma sugestão', async () => {
    const service = setup()
    const [first] = await service.getSuggestions(0)
    const results = await Promise.allSettled([
      service.acceptSuggestion(first!.id),
      service.rejectSuggestion(first!.id, 'Operador concorrente')
    ])
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
    const rejected = results.find(result => result.status === 'rejected')
    assert.ok(rejected && rejected.status === 'rejected')
    assert.equal(rejected.reason.status, 409)
  })

  it('filtra execução e estado sem misturar sugestões de outra análise', async () => {
    const service = setup()
    const next = await service.generateRun({})
    const suggestions = await service.getSuggestions(0, next.id)
    assert.equal(suggestions.length, next.suggestions.length)
    assert.ok(suggestions.every(suggestion => suggestion.runId === next.id && suggestion.status === 0))
    assert.deepEqual(await service.getSuggestions(3, next.id), [])
  })

  it('mantém respostas e sessões independentes', async () => {
    const firstSession = setup()
    const secondSession = setup()
    const list = await firstSession.getSuggestions(0)
    const firstId = list[0]!.id
    list[0]!.quantity = 999999
    assert.notEqual((await firstSession.getSuggestions(0))[0]!.quantity, 999999)
    await firstSession.acceptSuggestion(firstId)
    assert.equal((await firstSession.getSuggestions(1)).length, 1)
    assert.equal((await secondSession.getSuggestions(1)).length, 0)
  })

  it('retorna 404 para execução ou sugestão inexistente', async () => {
    const service = setup()
    const missing = '00000000-0000-4000-8000-000000000099'
    await assert.rejects(service.getRun(missing), hasStatus(404))
    await assert.rejects(service.acceptSuggestion(missing), hasStatus(404))
  })
})
