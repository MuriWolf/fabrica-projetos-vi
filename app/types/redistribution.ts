// ASP.NET Core serializes these enums as numbers (no JsonStringEnumConverter).
export const SuggestionStatus = { Pending: 0, Accepted: 1, Rejected: 2, Superseded: 3 } as const
export type SuggestionStatus = typeof SuggestionStatus[keyof typeof SuggestionStatus]
export const LocationKind = { Pharmacy: 0, HealthUnit: 1 } as const
export type LocationKind = typeof LocationKind[keyof typeof LocationKind]
export const RunStatus = { Succeeded: 0, Failed: 1 } as const
export type RunStatus = typeof RunStatus[keyof typeof RunStatus]

export interface RedistributionRunRequest {
  asOf?: string
  leadTimeDays?: number
  minShelfLifeDays?: number
  minTransferQty?: number
  donorDemandZ?: number
  receiverDemandZ?: number
  maxDistanceKm?: number
}

export type RunFormInput = {
  [K in keyof RedistributionRunRequest]?: K extends 'asOf' ? string | null : number | string | null
}

export interface RedistributionSuggestion {
  id: string
  runId: string
  medicineId: string
  batchId: string
  fromLocationId: string
  fromLocationKind: LocationKind | null
  toLocationId: string
  toLocationKind: LocationKind | null
  quantity: number
  expirationDate: string
  daysToExpiry: number
  projectedWasteAtSource: number
  distanceKm: number | null
  proximityCost: number
  // Unknown enum values stay unknown and can never enable a stock-changing action.
  status: SuggestionStatus | null
  decidedAt: string | null
  decidedBy: string | null
  rejectionReason: string | null
}

export interface RedistributionRun {
  id: string
  createdAt: string
  asOf: string
  horizonWeeks: number
  modelVersion: string
  servingTier: string
  status: RunStatus | null
  warnings: string[]
  unitsAtRisk: number
  unitsRescued: number
  residualWasteUnits: number
  alreadyExpiredBatches: number
  noForecastPairs: number
  suggestions: RedistributionSuggestion[]
}

export interface MlModelInfo {
  modelVersion: string
  servingTier: string
  trainedAt: string
  lastTrainWeek: string
  seriesCount: number
  weeksOfHistory: number
  coverageQ90: number | null
  availableVersions: string[]
}

export interface RedistributionMedicine {
  id: string
  name: string
  dosage: string
  unit: string
}
export interface RedistributionBatch {
  id: string
  medicineId: string
  batchNumber: string
  expirationDate: string
}
export interface RedistributionHealthUnit { id: string; name: string }

export interface RedistributionService {
  getSuggestions(status?: number, runId?: string): Promise<RedistributionSuggestion[]>
  getRun(id: string): Promise<RedistributionRun>
  generateRun(request: RedistributionRunRequest): Promise<RedistributionRun>
  acceptSuggestion(id: string): Promise<RedistributionSuggestion>
  rejectSuggestion(id: string, reason: string): Promise<RedistributionSuggestion>
  getModel(): Promise<MlModelInfo>
  getMedicines(): Promise<RedistributionMedicine[]>
  getBatches(): Promise<RedistributionBatch[]>
  getHealthUnits(): Promise<RedistributionHealthUnit[]>
}
