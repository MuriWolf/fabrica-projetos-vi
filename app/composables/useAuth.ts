import usersData from '~/mocks/users.json'
import { resolveApiBaseUrl } from '~/utils/api'
import { onlyDigits } from '~/utils/cpf'
import {
  ApiError,
  extractApiMessage,
  getConflictMessage,
  getErrorStatus,
  toApiError
} from '~/utils/errors'
import { normalizeRole, type UserRole } from '~/utils/roles'

export interface AuthUser {
  id: string
  email: string
  cpf: string
  role: UserRole
}

interface MockUser {
  id: string
  email: string
  password: string
  cpf: string
  role: UserRole
}

interface LoginResponse {
  token: string
  role?: string
}

const SESSION_MAX_AGE = 60 * 60 * 8 // 8 hours

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function generateMockToken(user: MockUser) {
  return `mock.${user.id}.${Date.now()}`
}

// Rebuild the session user so stale cookie fields are dropped.
function normalizeUser(value: AuthUser | null | undefined): AuthUser | null {
  if (!value) return null

  return {
    id: value.id,
    email: value.email,
    cpf: onlyDigits(value.cpf),
    // Legacy sessions stored "Regular" before roles were introduced.
    role: normalizeRole(value.role)
  }
}

function generateMockUserId() {
  return `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Single auth implementation for the whole app.
 *
 * While NUXT_PUBLIC_USE_MOCKS is true it authenticates against app/mocks/users.json.
 * When the backend is ready, set NUXT_PUBLIC_USE_MOCKS=false and it will call
 * POST /api/auth/login and GET /api/users/email/{email}.
 */
export function useAuth() {
  const config = useRuntimeConfig()
  const apiBaseUrl = resolveApiBaseUrl(config)

  // Kept in shared state so a registration made in mock mode can be used by login.
  const mockUsers = useState<MockUser[]>('mock_users', () =>
    (usersData.users as MockUser[]).map(user => ({ ...user }))
  )

  const tokenCookie = useCookie<string | null>('auth_token', {
    default: () => null,
    maxAge: SESSION_MAX_AGE,
    sameSite: 'lax',
    path: '/'
  })

  const userCookie = useCookie<AuthUser | null>('auth_user', {
    default: () => null,
    maxAge: SESSION_MAX_AGE,
    sameSite: 'lax',
    path: '/'
  })

  const token = useState<string>('auth_token', () => tokenCookie.value || '')
  const user = useState<AuthUser | null>('auth_user', () => normalizeUser(userCookie.value))
  const isLoading = useState<boolean>('auth_loading', () => false)

  const isAuthenticated = computed(() => !!token.value)
  const isAdmin = computed(() => user.value?.role === 'Admin')
  // Managers can run administrative operations restricted to them (alert generation).
  const isManager = computed(
    () => user.value?.role === 'Admin' || user.value?.role === 'Manager'
  )

  function setSession(newToken: string, newUser: AuthUser) {
    const normalizedUser = normalizeUser(newUser)

    token.value = newToken
    user.value = normalizedUser
    tokenCookie.value = newToken
    userCookie.value = normalizedUser
  }

  async function login(email: string, password: string) {
    isLoading.value = true

    try {
      const normalizedEmail = email.trim().toLowerCase()

      if (config.public.useMocks) {
        await delay(500)

        const found = mockUsers.value.find(
          user => user.email.toLowerCase() === normalizedEmail
        )

        if (!found || found.password !== password) {
          throw new Error('E-mail ou senha inválidos.')
        }

        const mockUser: AuthUser = {
          id: found.id,
          email: found.email,
          cpf: onlyDigits(found.cpf),
          role: normalizeRole(found.role)
        }

        setSession(generateMockToken(found), mockUser)
        return true
      }

      const response = await $fetch<LoginResponse>(`${apiBaseUrl}/api/auth/login`, {
        method: 'POST',
        body: { email: normalizedEmail, password },
        headers: { 'Content-Type': 'application/json' }
      })

      // The login response already carries the role; the user lookup fills in id/cpf.
      type RemoteUser = {
        id: string
        email: string
        cpf?: string
        Cpf?: string
        role?: string
        Role?: string
      }
      let remoteUser: RemoteUser | null = null

      try {
        remoteUser = await $fetch<RemoteUser>(
          `${apiBaseUrl}/api/users/email/${encodeURIComponent(normalizedEmail)}`,
          { headers: { Authorization: `Bearer ${response.token}` } }
        )
      } catch {
        // Keep login working while the backend endpoint is unavailable.
      }

      const authenticatedUser: AuthUser = {
        id: remoteUser?.id || '',
        email: remoteUser?.email || normalizedEmail,
        // Accept both camelCase and PascalCase while the backend contract settles.
        cpf: onlyDigits(remoteUser?.cpf || remoteUser?.Cpf),
        // Prefer the user record, then the login response, then Operator.
        role: normalizeRole(remoteUser?.role || remoteUser?.Role || response.role)
      }

      setSession(response.token, authenticatedUser)
      return true
    } catch (error: any) {
      const message =
        extractApiMessage(error?.data ?? error?.response?._data) ||
        'E-mail ou senha inválidos.'

      throw new ApiError(message, getErrorStatus(error), error?.data)
    } finally {
      isLoading.value = false
    }
  }

  async function register(email: string, password: string, cpf: string) {
    isLoading.value = true

    try {
      const normalizedEmail = email.trim().toLowerCase()
      const normalizedCpf = onlyDigits(cpf)

      if (config.public.useMocks) {
        await delay(600)

        const emailExists = mockUsers.value.some(
          user => user.email.toLowerCase() === normalizedEmail
        )

        if (emailExists) {
          throw new ApiError('E-mail já cadastrado.', 409)
        }

        const cpfExists = mockUsers.value.some(
          user => onlyDigits(user.cpf) === normalizedCpf
        )

        if (cpfExists) {
          throw new ApiError('CPF já cadastrado.', 409)
        }

        const newUser: MockUser = {
          id: generateMockUserId(),
          email: normalizedEmail,
          password,
          cpf: normalizedCpf,
          // Self-registered accounts are Operators, matching the backend default.
          role: 'Operator'
        }

        mockUsers.value.push(newUser)

        setSession(generateMockToken(newUser), {
          id: newUser.id,
          email: newUser.email,
          cpf: newUser.cpf,
          role: newUser.role
        })

        return true
      }

      await $fetch(`${apiBaseUrl}/api/users`, {
        method: 'POST',
        body: {
          email: normalizedEmail,
          password,
          cpf: normalizedCpf
        },
        headers: { 'Content-Type': 'application/json' }
      })

      // Sign in immediately after the account is created.
      await login(normalizedEmail, password)
      return true
    } catch (error: any) {
      // Mock validations already provide a friendly, field-specific message.
      if (error instanceof ApiError) throw error

      const apiError = toApiError(error, 'Não foi possível criar a conta.')

      if (apiError.status === 409) {
        throw new ApiError(
          getConflictMessage(apiError.message),
          apiError.status,
          apiError.data
        )
      }

      throw apiError
    } finally {
      isLoading.value = false
    }
  }

  async function logout() {
    token.value = ''
    user.value = null
    tokenCookie.value = null
    userCookie.value = null
  }

  function restoreAuth() {
    token.value = tokenCookie.value || ''
    user.value = normalizeUser(userCookie.value)
  }

  function updateUser(updates: Partial<AuthUser>) {
    if (!user.value) return

    const updatedUser = normalizeUser({ ...user.value, ...updates })
    if (!updatedUser) return

    user.value = updatedUser
    userCookie.value = updatedUser
  }

  function getAuthHeader() {
    if (!token.value) return {}

    return {
      headers: {
        Authorization: `Bearer ${token.value}`
      }
    }
  }

  return {
    token,
    user,
    isAuthenticated,
    isAdmin,
    isManager,
    isLoading,
    login,
    register,
    logout,
    restoreAuth,
    updateUser,
    getAuthHeader
  }
}
