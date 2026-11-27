import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildRunRequest,
  canDecideSuggestion,
  formatDateOnly,
  formatDistance,
  normalizeLocationKind,
  normalizeRunStatus,
  normalizeSuggestionStatus,
  validateRejectionReason
} from '../app/utils/redistribution.ts'
import { suggestionFixture } from './fixtures/redistribution.ts'

function isInvalidInput(error: unknown) {
  assert.equal((error as { status?: number }).status, 400)
  return true
}

describe('Contrato de geração: campos opcionais do DTO C#', () => {
  it('usa os padrões do backend quando o formulário está vazio', () => {
    assert.deepEqual(buildRunRequest({}), {})
    assert.deepEqual(buildRunRequest({
      asOf: '',
      leadTimeDays: '',
      minShelfLifeDays: '',
      minTransferQty: '',
      donorDemandZ: '',
      receiverDemandZ: '',
      maxDistanceKm: ''
    }), {})
  })

  it('preserva zero válido e converte números de inputs HTML', () => {
    assert.deepEqual(buildRunRequest({
      asOf: '2026-10-26',
      leadTimeDays: '0',
      minShelfLifeDays: 0,
      minTransferQty: '1',
      donorDemandZ: '0',
      receiverDemandZ: 0,
      maxDistanceKm: '0.1'
    }), {
      asOf: '2026-10-26',
      leadTimeDays: 0,
      minShelfLifeDays: 0,
      minTransferQty: 1,
      donorDemandZ: 0,
      receiverDemandZ: 0,
      maxDistanceKm: 0.1
    })
  })

  it('aceita os limites superiores publicados no backend', () => {
    const values = {
      leadTimeDays: 30,
      minShelfLifeDays: 365,
      minTransferQty: 100000,
      donorDemandZ: 3,
      receiverDemandZ: 3,
      maxDistanceKm: 100000
    }
    assert.deepEqual(buildRunRequest(values), values)
  })

  for (const [field, value] of [
    ['leadTimeDays', -1], ['leadTimeDays', 31], ['leadTimeDays', 1.5],
    ['minShelfLifeDays', -1], ['minShelfLifeDays', 366], ['minShelfLifeDays', 0.5],
    ['minTransferQty', 0], ['minTransferQty', 100001], ['minTransferQty', 2.5],
    ['donorDemandZ', -0.1], ['donorDemandZ', 3.1],
    ['receiverDemandZ', -0.1], ['receiverDemandZ', 3.1],
    ['maxDistanceKm', 0], ['maxDistanceKm', 100001],
    ['maxDistanceKm', Number.POSITIVE_INFINITY], ['leadTimeDays', Number.NaN],
    ['minTransferQty', 'dez']
  ] as const) {
    it(`impede ${field}=${String(value)} antes de chamar a API`, () => {
      assert.throws(() => buildRunRequest({ [field]: value }), isInvalidInput)
    })
  }

  it('valida calendário e mantém DateOnly sem timestamp', () => {
    assert.deepEqual(buildRunRequest({ asOf: '2024-02-29' }), { asOf: '2024-02-29' })
    for (const asOf of ['2026-02-29', '2026-04-31', '2026-13-01', '26/10/2026', '2026-10-26T00:00:00Z']) {
      assert.throws(() => buildRunRequest({ asOf }), isInvalidInput)
    }
  })
})

describe('Contrato de recusa: razão humana obrigatória', () => {
  it('remove espaços externos e aceita 3 a 500 caracteres', () => {
    assert.equal(validateRejectionReason('  Sem transporte disponível  '), 'Sem transporte disponível')
    assert.equal(validateRejectionReason('abc'), 'abc')
    assert.equal(validateRejectionReason('x'.repeat(500)), 'x'.repeat(500))
  })

  it('rejeita razões vazias, curtas após trim ou acima de 500', () => {
    for (const reason of ['', '   ', 'ab', '  a  ', 'x'.repeat(501)]) {
      assert.throws(() => validateRejectionReason(reason), isInvalidInput)
    }
  })
})

describe('Enums do backend e autorização de decisão pelo estado', () => {
  it('preserva enums numéricos, inclusive Pending=0 e Pharmacy=0', () => {
    for (const status of [0, 1, 2, 3]) assert.equal(normalizeSuggestionStatus(status), status)
    for (const kind of [0, 1]) assert.equal(normalizeLocationKind(kind), kind)
    for (const status of [0, 1]) assert.equal(normalizeRunStatus(status), status)
  })

  it('não transforma valores desconhecidos ou vazios em Pending', () => {
    for (const status of [undefined, null, '', 'unexpected', -1, 4, {}, true, false, Number.NaN]) {
      assert.equal(normalizeSuggestionStatus(status), null)
    }
    assert.equal(normalizeLocationKind(2), null)
    assert.equal(normalizeRunStatus(2), null)
  })

  it('só permite decidir sugestões pendentes', () => {
    for (const status of [0, 1, 2, 3, 99, null]) {
      const suggestion = { ...suggestionFixture(), status } as Parameters<typeof canDecideSuggestion>[0]
      assert.equal(canDecideSuggestion(suggestion), status === 0)
    }
  })
})

describe('Apresentação de dados sem atribuir significado inexistente', () => {
  it('mantém o dia de referência/validade em timezone brasileiro', () => {
    const original = process.env.TZ
    try {
      process.env.TZ = 'America/Sao_Paulo'
      assert.equal(formatDateOnly('2026-10-26'), '26/10/2026')
      assert.equal(formatDateOnly('2026-11-19T00:00:00Z'), '19/11/2026')
      assert.equal(formatDateOnly('2024-02-29'), '29/02/2024')
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  it('não inventa uma distância quando o backend retorna null', () => {
    assert.match(formatDistance(null), /não|indispon|—/i)
    assert.match(formatDistance(0), /^0(?:[,.]0+)?\s*km$/)
    assert.match(formatDistance(1.5), /1,5.*km/)
  })
})
