export type StockMovementType = 'Entry' | 'Exit' | 'TransferIn' | 'TransferOut' | 'Loss'

export interface StockMovementRecord {
  id: string
  stockId: string
  batchId: string
  medicineId: string
  type: StockMovementType
  quantity: number
  // Empty when the backend does not expose the event date.
  occurredAt: string
  transferId?: string | null
}

export interface ApiMovement {
  id: string
  stockId: string
  batchId: string
  medicineId: string
  type: StockMovementType | number | string
  quantity: number
  occurredAt?: string | null
  transferId?: string | null
}

const MOVEMENT_TYPE_BY_VALUE: Record<number, StockMovementType> = {
  0: 'Entry',
  1: 'Exit',
  2: 'TransferIn',
  3: 'TransferOut',
  4: 'Loss'
}

const MOVEMENT_TYPE_NAMES: StockMovementType[] = [
  'Entry', 'Exit', 'TransferIn', 'TransferOut', 'Loss'
]

export function normalizeMovementType(type: ApiMovement['type']): StockMovementType | null {
  if (typeof type === 'number') return MOVEMENT_TYPE_BY_VALUE[type] ?? null
  if (typeof type !== 'string' || !type.trim()) return null

  const numeric = Number(type)
  if (!Number.isNaN(numeric)) return MOVEMENT_TYPE_BY_VALUE[numeric] ?? null

  return MOVEMENT_TYPE_NAMES.find(
    item => item.toLowerCase() === type.trim().toLowerCase()
  ) ?? null
}

/** Supports both the integrated API array and the paginated API contract. */
export function normalizeStockMovements(
  response: ApiMovement[] | { items?: ApiMovement[] | null }
): StockMovementRecord[] {
  const list = Array.isArray(response) ? response : response.items ?? []

  return list.flatMap(movement => {
    const type = normalizeMovementType(movement.type)
    if (!type) return []

    return [{
      id: movement.id,
      stockId: movement.stockId,
      batchId: movement.batchId,
      medicineId: movement.medicineId,
      type,
      quantity: movement.quantity,
      // Never substitute the load time for an unknown event date.
      occurredAt: movement.occurredAt || '',
      transferId: movement.transferId ?? null
    }]
  })
}
