/**
 * Respostas ilustrativas do contrato C# fornecido com a tarefa.
 * Não representam previsões executadas nem dados de produção.
 */
export function suggestionFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: '10000000-0000-4000-8000-000000000001',
    runId: '20000000-0000-4000-8000-000000000001',
    medicineId: '30000000-0000-4000-8000-000000000001',
    batchId: '40000000-0000-4000-8000-000000000001',
    fromLocationId: '50000000-0000-4000-8000-000000000001',
    fromLocationKind: 0,
    toLocationId: '60000000-0000-4000-8000-000000000001',
    toLocationKind: 1,
    quantity: 40,
    expirationDate: '2026-11-19T00:00:00Z',
    daysToExpiry: 24,
    projectedWasteAtSource: 65.5,
    distanceKm: null,
    proximityCost: 2,
    status: 0,
    decidedAt: null,
    decidedBy: null,
    rejectionReason: null,
    ...overrides
  }
}

export function runFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    createdAt: '2026-10-26T14:00:00Z',
    asOf: '2026-10-26',
    horizonWeeks: 12,
    modelVersion: 'exemplo-contrato-v1',
    servingTier: 'baseline',
    status: 0,
    warnings: [],
    unitsAtRisk: 65.5,
    unitsRescued: 40,
    residualWasteUnits: 25.5,
    alreadyExpiredBatches: 0,
    noForecastPairs: 0,
    suggestions: [suggestionFixture()],
    ...overrides
  }
}

export function modelFixture(overrides: Record<string, unknown> = {}) {
  return {
    modelVersion: 'exemplo-contrato-v1',
    servingTier: 'baseline',
    trainedAt: '2026-10-26T12:00:00Z',
    lastTrainWeek: '2026-10-19',
    seriesCount: 264,
    weeksOfHistory: 156,
    coverageQ90: null,
    availableVersions: ['exemplo-contrato-v1'],
    ...overrides
  }
}
