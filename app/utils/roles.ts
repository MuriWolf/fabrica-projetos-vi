export type UserRole = 'Admin' | 'Manager' | 'Operator'

export const USER_ROLES: UserRole[] = ['Admin', 'Manager', 'Operator']

const ROLE_LABELS: Record<UserRole, string> = {
  Admin: 'Administrador',
  Manager: 'Gerente',
  Operator: 'Operador'
}

/**
 * Normalizes a role coming from the API, a mock file or an old session cookie.
 * Unknown values (including the legacy "Regular") fall back to Operator, which
 * is the backend default for self-registered accounts.
 */
export function normalizeRole(value: unknown): UserRole {
  if (typeof value !== 'string') return 'Operator'

  const candidate = value.trim()
  const match = USER_ROLES.find(role => role.toLowerCase() === candidate.toLowerCase())

  return match || 'Operator'
}

export function roleLabel(value: unknown): string {
  return ROLE_LABELS[normalizeRole(value)]
}
