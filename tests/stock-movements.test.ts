import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { normalizeStockMovements } from '../app/utils/stockMovements.ts'

const movements = [
  { id: 'out-1', stockId: 'origin', batchId: 'batch-1', medicineId: 'medicine-1', type: 3, quantity: 40 },
  { id: 'in-1', stockId: 'destination', batchId: 'batch-1', medicineId: 'medicine-1', type: 2, quantity: 40 }
]

describe('Compatibilidade das movimentações geradas pelo remanejamento', () => {
  it('preserva TransferOut e TransferIn no array retornado pela API anexada', () => {
    const result = normalizeStockMovements(movements)
    assert.equal(result.length, 2)
    assert.deepEqual(result.map(movement => movement.type), ['TransferOut', 'TransferIn'])
    assert.equal(result[0]?.quantity, 40)
  })

  it('também aceita a resposta paginada utilizada pelo frontend original', () => {
    assert.deepEqual(normalizeStockMovements({ items: movements }), normalizeStockMovements(movements))
    assert.deepEqual(normalizeStockMovements({ items: [] }), [])
  })

  it('não inventa data de ocorrência nem vínculo de transferência ausentes no DTO', () => {
    for (const movement of normalizeStockMovements(movements)) {
      assert.equal(movement.occurredAt, '')
      assert.equal(movement.transferId, null)
    }
  })

  it('preserva metadados quando estão presentes e descarta enum não reconhecido', () => {
    const result = normalizeStockMovements([
      { ...movements[0]!, occurredAt: '2026-10-26T14:00:00Z', transferId: 'transfer-1' },
      { ...movements[1]!, type: 99 }
    ])
    assert.equal(result.length, 1)
    assert.equal(result[0]?.occurredAt, '2026-10-26T14:00:00Z')
    assert.equal(result[0]?.transferId, 'transfer-1')
  })
})
