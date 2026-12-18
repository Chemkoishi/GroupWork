import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { Relay } from '../server/gemini-apps.mjs'
import { agyLimits, codexLimits } from '../server/usage.mjs'
import { bind, initial, upgrade, mentions, parseMentions } from '../shared.mjs'
test('多角色点名，独立同源和旧版会话迁移', () => {
  const s = initial()
  for (const name of ['总控', '后端', '评审 1', '评审 2'])
    s.personas.push({ provider: 'codex', name, id: 'role-' + crypto.randomUUID() })
  const members = s.personas.map((r) => r.id)
  bind(s)
  assert.deepEqual(mentions('@评审 2 @后端 @评审 1', members), [members[3], members[1], members[2]])
  assert.equal(parseMentions('@评审 2 写报告', members, true), '写报告')
  const old = initial()
  delete old.personas
  old.rooms = old.rooms.filter((r) => r.id !== 'gemini')
  old.rooms[0].members = ['chat', 'codex', 'agy']
  old.rooms[0].memory = '保留'
  assert.equal(upgrade(old).rooms[0].memory, '保留')
  assert.equal(upgrade(old).rooms.length, 5)
  bind(initial())
})
test('额度统一换算为剩余量，缺失不补零', () => {
  assert.equal(codexLimits({ primary: { usedPercent: 21, windowDurationMins: 300 } })[0].remaining, 79)
  assert.equal(
    agyLimits({
      command: {
        data: {
          groups: [{ name: 'Gemini models', buckets: [{ window: 'weekly', remaining_fraction: 0.517 }] }],
        },
      },
    })[0].remaining,
    51.7,
  )
  assert.deepEqual(agyLimits(null), [])
})
test('临时任务单向授权、Google DCR、PKCE、MCP 及手机单次回复', async (t) => {
  const actual = !!process.env.GROUPWORK_EXTERNAL_TEST
  const local = async (handler) => {
    const server = createServer((req, res) => handler(req, res, 'http://127.0.0.1:' + server.address().port))
    await new Promise((f) => server.listen(0, '127.0.0.1', f))
    return {
      url: 'http://127.0.0.1:' + server.address().port,
      close: () => {
        server.close()
        server.closeAllConnections()
      },
    }
  }
  const bridge = actual ? new Relay() : new Relay(local)
  t.after(() => bridge.close())
  await bridge.open()
  const base = bridge.channel.url
  const request = (path, body, auth, extra = {}) =>
    fetch(base + path, {
      signal: AbortSignal.timeout(20000),
      redirect: 'manual',
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
        ...extra,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  for (const path of [
    '/api/start',
    '/api/run',
    '/api/exit',
    '/api/relay-pair',
    '/credentials.bin',
    '/',
    '/server/main.mjs',
  ]) {
    assert.equal((await request(path)).status, 404)
  }
  assert.equal((await request('/mcp', {})).status, 401)
  assert.equal((await request('/register', { redirect_uris: ['https://example.net/return'] })).status, 400)
  const redirect_uri = 'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-test'
  const reg = await (
    await request('/register', { redirect_uris: [redirect_uri], token_endpoint_auth_method: 'none' })
  ).json()
  const v = randomBytes(32).toString('base64url'),
    ch = createHash('sha256').update(v).digest('base64url')
  const auth = await request(
    '/authorize?' +
      new URLSearchParams({
        state: 's',
        code_challenge: ch,
        code_challenge_method: 'S256',
        response_type: 'code',
        client_id: reg.client_id,
        redirect_uri,
        resource: base + '/mcp',
      }),
  )
  const id = (await auth.text()).match(/name="request" value="([^"]+)"/)[1]
  const one = bridge.pairCode()
  assert.equal((await request('/authorize', { request: id, pair: 'wrong' })).status, 403)
  const redirect = await request('/authorize', { request: id, pair: one.value })
  assert.equal(redirect.status, 303)
  const authCode = new URL(redirect.headers.get('location')).searchParams.get('code')
  const fields = {
    grant_type: 'authorization_code',
    code: authCode,
    client_id: reg.client_id,
    code_verifier: v,
    redirect_uri,
  }
  assert.equal((await request('/token', { ...fields, code_verifier: 'x'.repeat(43) })).status, 400)
  const tokens = await (await request('/token', fields)).json()
  assert.equal((await request('/token', fields)).status, 400)
  const call = async (method, params = {}) =>
    (await (await request('/mcp', { jsonrpc: '2.0', id: 42, method, params }, tokens.access_token)).json())
      .result
  const invoke = (name, ticket, answer) => call('tools/call', { name, arguments: { ticket, answer } })
  assert.deepEqual(
    (await call('tools/list')).tools.map((t) => t.name),
    ['groupwork_get_task', 'groupwork_submit_reply'],
  )
  const pending = bridge.wait('test', '测试任务 001', new AbortController().signal, () => {})
  const { ticket } = bridge.task('test')
  assert.equal((await invoke('groupwork_get_task', 'not-a-ticket')).isError, true)
  assert.equal((await invoke('groupwork_submit_reply', ticket, 'x')).isError, true)
  assert.ok((await invoke('groupwork_get_task', ticket)).content[0].text.includes('测试任务'))
  assert.equal((await invoke('groupwork_submit_reply', ticket, '模拟回传')).isError, false)
  assert.equal((await pending).text, '模拟回传')
  assert.equal((await invoke('groupwork_submit_reply', ticket, 'again')).isError, true)
  bridge.revoke()
  assert.equal((await request('/mcp', {}, tokens.access_token)).status, 401)
  const phone = bridge.wait('phone', '样例任务', new AbortController().signal, () => {})
  const secret = bridge.task('phone').link.split('#')[1]
  assert.equal((await request('/task/read', {}, 'x')).status, 410)
  assert.equal((await (await request('/task/read', {}, secret)).json()).question, '样例任务')
  assert.equal((await request('/task/answer', { answer: '收到' }, secret)).status, 200)
  assert.equal((await phone).text, '收到')
  assert.equal((await request('/task/answer', { answer: '再次' }, secret)).status, 410)
  const ctrl = new AbortController()
  const cancel = bridge.wait('cancel', 'test', ctrl.signal, () => {})
  const token = bridge.task('cancel').link.split('#')[1]
  ctrl.abort()
  await assert.rejects(cancel)
  assert.equal((await request('/task/read', {}, token)).status, 410)
})
