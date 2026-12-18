import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import { ChatGPT, consumeResponses, validateId } from '../server/chatgpt.mjs'
import { ids, mentions, historyFor, context } from '../shared.mjs'

test('提及、别名、去重与邮箱', () => {
  assert.deepEqual(mentions('请 @agy 和 @codex，@Gemini 补充', ids), ['agy', 'codex', 'gemini'])
  assert.deepEqual(mentions('1@codex.org', ids), [])
  assert.deepEqual(mentions('@所有人 看看 @gpt', ids), ids)
  assert.deepEqual(mentions('@chatgpt', ['codex']), [])
})
test('仅加入近期完成消息，不带入失败内容', () => {
  const logs = Array.from({ length: 50 }, (_, i) => ({ who: 'me', text: String(i) }))
  assert.equal(historyFor(logs).length, 24)
  assert.equal(historyFor([...logs, { status: 'error', text: 'no' }]).at(-1).text, '49')
  const r = context({
    id: 'chat',
    prompt: 'OK',
    memory: '青松',
    history: historyFor(logs),
    file: { name: 'a.txt', text: 'ABC' },
  })
  assert.ok(r.input.endsWith('OK') && r.input.includes('青松') && r.input.includes('ABC'))
})
test('流式回复要等到 completed，并拒绝中途失败', async () => {
  const log = (arr) => new Response(arr.map((o) => 'data: ' + JSON.stringify(o) + '\r\n\r\n').join('')).body
  const part = { type: 'response.output_text.delta', delta: '海' }
  const events = []
  const out = await consumeResponses(
    log([part, { type: 'response.completed', response: { usage: { total_tokens: 42 } } }]),
    (e) => events.push(e),
  )
  assert.deepEqual(events, [{ delta: '海' }])
  assert.deepEqual(out, { text: '海', usage: 42 })
  await assert.rejects(
    consumeResponses(log([part]), () => {}),
    /中断/,
  )
  await assert.rejects(
    consumeResponses(
      log([
        {
          type: 'response.failed',
          response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } },
        },
      ]),
      () => {},
    ),
    /额度/,
  )
})
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k' }
function token(payload) {
  const body = [{ alg: 'RS256', kid: 'k' }, payload]
    .map((x) => Buffer.from(JSON.stringify(x)).toString('base64url'))
    .join('.')
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')
}
const origin = 'http://127.0.0.1:12345'
const json = (obj) =>
  new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } })
test('ChatGPT 模拟授权、签名、模型发现、续签与推理请求', async (t) => {
  let vault = {}
  const client = new ChatGPT({ read: () => vault, save: (v) => (vault = v) })
  const u = new URL(client.start(origin)),
    q = u.searchParams
  assert.equal(u.origin, 'https://auth.openai.com')
  assert.equal(q.get('redirect_uri'), origin + '/auth/callback')
  assert.equal(q.get('client_id'), 'dynamic_agent_client')
  assert.equal(q.get('ext_agent_host_id'), vault.host)
  const claims = {
    iss: u.origin,
    aud: 'registered',
    email: 'test@example.com',
    sub: 'abc',
    exp: Date.now() / 1000 + 600,
    nonce: q.get('nonce'),
  }
  assert.throws(() => validateId(token(claims), [jwk], 'registered', 'bogus'))
  assert.throws(() => validateId(token(claims), [jwk], 'other', claims.nonce))
  assert.throws(() => validateId(token({ ...claims, exp: 12 }), [jwk], 'registered', claims.nonce))
  const callback = new URLSearchParams({ state: q.get('state'), client_id: 'registered', code: 'code' })
  let calls = 0,
    renew = 0,
    req
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls++
    if (url.endsWith('/oauth/token')) {
      const form = opts.body
      assert.equal(form.get('client_id'), 'registered')
      if (form.get('grant_type') === 'refresh_token') {
        renew++
        assert.equal(form.get('refresh_token'), 'refresh1')
        return json({ access_token: 'access2', refresh_token: 'refresh2', expires_in: 3500 })
      }
      assert.equal(form.get('redirect_uri'), q.get('redirect_uri'))
      assert.equal(
        createHash('sha256').update(form.get('code_verifier')).digest('base64url'),
        q.get('code_challenge'),
      )
      return json({
        id_token: token(claims),
        access_token: 'access1',
        refresh_token: 'refresh1',
        expires_in: 1200,
        scope: q.get('scope'),
      })
    }
    if (url.endsWith('jwks.json')) return json({ keys: [jwk] })
    if (url.endsWith('/v1/models'))
      return json({
        models: [
          { slug: 'hidden', visibility: 'hide' },
          { slug: 'chosen', display_name: 'Chosen', visibility: 'list' },
        ],
      })
    assert.equal(url, 'https://api.openai.com/v1/responses')
    req = JSON.parse(opts.body)
    return new Response(
      'data: {"type":"response.output_text.delta","delta":"ok"}\n\ndata: {"type":"response.completed","response":{}}\n\n',
    )
  })
  await assert.rejects(client.finish(new URLSearchParams('state=wrong')))
  assert.equal(calls, 0)
  await client.finish(callback)
  await assert.rejects(client.finish(callback))
  assert.equal(client.status().plan, true)
  assert.equal(JSON.stringify(client.status()).includes('access1'), false)
  assert.equal((await client.catalog())[0].id, 'chosen')
  vault.account.expiry = 1
  await Promise.all([client.token('plan'), client.token('plan')])
  assert.equal(renew, 1)
  assert.equal(vault.account.refresh, 'refresh2')
  const ok = await client.run({ chatMode: 'plan' }, 'chat', 'hello', new AbortController().signal, () => {})
  assert.equal(ok.text, 'ok')
  assert.equal(req.model, 'chosen')
  assert.equal(req.stream, true)
  assert.equal(req.store, false)
  client.commit({ apiKey: 'test' })
  await client.run({ chatMode: 'api' }, 'chat', 'hi', new AbortController().signal, () => {})
  assert.equal(req.model, 'chat-latest')
})
test('拒绝授权后不交换凭据', async () => {
  const c = new ChatGPT({ read: () => ({}), save: () => {} })
  const u = new URL(c.start(origin))
  await assert.rejects(
    c.finish(new URLSearchParams({ state: u.searchParams.get('state'), error: 'access_denied' })),
  )
  assert.equal(c.status().plan, false)
  assert.equal(c.status().pending, false)
})
