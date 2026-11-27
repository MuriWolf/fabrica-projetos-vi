import assert from 'node:assert/strict'
import { createServer, type Server, type IncomingMessage } from 'node:http'
import { after, describe, it } from 'node:test'
import { createApp, defineEventHandler, getRouterParam, proxyRequest, toNodeListener, createError } from 'h3'
import { createSourceClient } from '../scripts/integration-ml.mjs'
import { runFixture, suggestionFixture } from './fixtures/redistribution.ts'

interface ObservedRequest { path: string; method: string; authorization: string | undefined; body: string }
const servers: Server[] = []
after(async () => {
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

async function listen(server: Server): Promise<string> {
  servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Local test server did not bind.')
  return `http://127.0.0.1:${address.port}`
}

async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function setupTransport() {
  const observed: ObservedRequest[] = []
  const upstream = createServer(async (request, response) => {
    const body = await bodyOf(request)
    const path = request.url || ''
    observed.push({ path, method: request.method || 'GET', authorization: request.headers.authorization, body })
    response.setHeader('Content-Type', 'application/json')
    if (path === '/api/auth/login') {
      const input = JSON.parse(body)
      if (input.email !== 'operator@example.test' || input.password !== 'only-a-test-password') {
        response.writeHead(401).end(JSON.stringify({ message: 'Credenciais inválidas.' }))
        return
      }
      response.end(JSON.stringify({ token: 'integration-test-jwt', role: 'Operator' }))
      return
    }
    if (request.headers.authorization !== 'Bearer integration-test-jwt') {
      response.writeHead(401).end()
      return
    }
    if (path.startsWith('/api/users/email/')) {
      response.end(JSON.stringify({ id: '30000000-0000-4000-8000-000000000001', email: 'operator@example.test', cpf: null, role: 'Operator' }))
      return
    }
    if (path.startsWith('/api/redistribution/suggestions?')) {
      response.end(JSON.stringify([suggestionFixture()]))
      return
    }
    if (path === '/api/redistribution/runs') {
      response.writeHead(201).end(JSON.stringify(runFixture()))
      return
    }
    if (path.endsWith('/reject')) {
      response.end(JSON.stringify(suggestionFixture({ status: 2, rejectionReason: JSON.parse(body).reason })))
      return
    }
    response.writeHead(404).end()
  })
  const upstreamUrl = await listen(upstream)

  // Route registration is exercised against the actual Nitro instance by the
  // integration script. Here H3 supplies the same event/parameter to the real
  // source handler so headers, status, query and JSON forwarding are verified.
  Object.assign(globalThis, { defineEventHandler, getRouterParam, proxyRequest, createError })
  const proxyModuleUrl = new URL('../server/api/[...path].ts', import.meta.url).href
  const { default: proxyHandler } = await import(proxyModuleUrl)
  const app = createApp()
  app.use(defineEventHandler(event => {
    const pathname = (event.node.req.url || '').split('?')[0]!
    event.context.params = { path: pathname.replace(/^\/api\//, '') }
    return proxyHandler(event)
  }))
  const frontendUrl = await listen(createServer(toNodeListener(app)))
  const client = await createSourceClient({ frontendUrl, apiProxyTarget: upstreamUrl })
  return { observed, frontendUrl, client }
}

describe('Comunicação HTTP do cliente real através do proxy H3', () => {
  it('login conserva o papel retornado e Bearer atravessa o proxy com status=0 e runId', async () => {
    const h = await setupTransport()
    await h.client.auth.login('operator@example.test', 'only-a-test-password')
    assert.equal(h.client.auth.user.value.role, 'Operator')
    assert.equal(h.client.auth.token.value, 'integration-test-jwt')
    const suggestions = await h.client.service.getSuggestions(0, '20000000-0000-4000-8000-000000000001')
    assert.equal(suggestions.length, 1)
    const request = h.observed.at(-1)!
    const url = new URL(request.path, 'http://upstream.test')
    assert.equal(request.authorization, 'Bearer integration-test-jwt')
    assert.equal(url.pathname, '/api/redistribution/suggestions')
    assert.equal(url.searchParams.get('status'), '0')
    assert.equal(url.searchParams.get('take'), '500')
    assert.equal(url.searchParams.get('runId'), '20000000-0000-4000-8000-000000000001')
  })

  it('corpo e método dos POSTs atravessam o proxy sem duplicar o prefixo /api', async () => {
    const h = await setupTransport()
    await h.client.auth.login('operator@example.test', 'only-a-test-password')
    await h.client.service.generateRun({ asOf: '2026-10-26', leadTimeDays: 0, receiverDemandZ: 0 })
    const generation = h.observed.at(-1)!
    assert.equal(generation.path, '/api/redistribution/runs')
    assert.equal(generation.method, 'POST')
    assert.deepEqual(JSON.parse(generation.body), { asOf: '2026-10-26', leadTimeDays: 0, receiverDemandZ: 0 })
    const rejected = await h.client.service.rejectSuggestion('10000000-0000-4000-8000-000000000001', '  Sem transporte  ')
    assert.equal(rejected.status, 2)
    assert.deepEqual(JSON.parse(h.observed.at(-1)!.body), { reason: 'Sem transporte' })
    assert.equal(h.observed.filter(item => item.path === '/api/redistribution/runs').length, 1)
  })

  it('401 do backend atravessa o proxy e limpa estado/cookies da sessão', async () => {
    const h = await setupTransport()
    await h.client.auth.login('operator@example.test', 'only-a-test-password')
    h.client.auth.token.value = 'expired-test-token'
    await assert.rejects(h.client.service.getSuggestions(), (error: unknown) => (error as { statusCode?: number }).statusCode === 401)
    assert.equal(h.client.auth.token.value, '')
    assert.equal(h.client.auth.user.value, null)
    assert.equal(h.client.cookies.get('auth_token').value, null)
    assert.equal(h.client.cookies.get('auth_user').value, null)
    assert.equal(h.client.navigations.at(-1), '/login')
  })
})
