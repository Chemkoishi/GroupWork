import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { loadVault, saveVault, cleanError } from './storage.mjs'

const issuer = 'https://auth.openai.com',
  api = 'https://api.openai.com/v1'
const tokenUrl = issuer + '/api/accounts/oauth/token'
const planScope = 'chatgpt.tokens.use.direct'
const rand = () => randomBytes(32).toString('base64url')
const decode = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'))
function detail(obj) {
  const err = obj?.response?.error || obj?.error || obj || {}
  const code = typeof err === 'string' ? err : err.code
  if (code === 'invalid_grant') return '授权已过期，请重新使用 ChatGPT 登录。'
  if (code?.includes('sharing_usage') || code === 'insufficient_quota')
    return '额度不足或暂不可用，请检查当前连接的用量设置。'
  return cleanError(err.message || obj?.message || code || '请求未成功，请检查网络与账号权限。')
}
async function getJson(url, options = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(25000), redirect: 'error', ...options })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Error('OpenAI ' + res.status + ' · ' + detail(json))
  return json
}
const exchange = (form) =>
  getJson(tokenUrl, { method: 'POST', body: new URLSearchParams({ ...form, resource: api }) })
export function validateId(jwt, keys, client, nonce, previous) {
  const [header, payload, sig, rest] = String(jwt).split('.')
  if (!sig || rest !== undefined) throw Error('登录响应缺少有效身份信息。')
  const h = decode(header),
    key = keys.find((k) => k.kid === h.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig'))
  if (
    !key ||
    h.alg !== 'RS256' ||
    !verify(
      'RSA-SHA256',
      Buffer.from(header + '.' + payload),
      createPublicKey({ key, format: 'jwk' }),
      Buffer.from(sig, 'base64url'),
    )
  )
    throw Error('OpenAI 身份签名验证失败。')
  const p = decode(payload),
    now = Date.now() / 1000
  if (
    p.iss !== issuer ||
    ![p.aud].flat().includes(client) ||
    (p.azp && p.azp !== client) ||
    !(p.exp > now) ||
    (p.nbf && p.nbf > now + 60) ||
    (p.iat && p.iat > now + 60) ||
    !p.sub ||
    (nonce && p.nonce !== nonce) ||
    (previous && p.sub !== previous)
  )
    throw Error('账号或登录回调验证未通过，请重新登录。')
  return p
}
function credentials(t, base = {}) {
  const scopes = (t.scope !== undefined ? String(t.scope).split(/\s+/) : base.scopes) || []
  if (!t.access_token || !scopes.includes(planScope) || !scopes.includes('resource.invoke'))
    throw Error('未获准使用 ChatGPT 套餐。请重新登录并在授权页勾选套餐使用权限。')
  return {
    ...base,
    access: t.access_token,
    refresh: t.refresh_token || base.refresh,
    scopes,
    expiry: Date.now() + (Number(t.expires_in) || 3600) * 1000,
  }
}

export class ChatGPT {
  constructor(storage = { read: loadVault, save: saveVault }) {
    this.storage = storage
    this.vault = storage.read()
    if (!this.vault.host) this.commit({ host: 'urn:uuid:' + randomUUID() })
    this.pending = null
    this.message = ''
    this.models = []
  }
  commit(patch) {
    const next = { ...this.vault, ...patch }
    this.storage.save(next)
    this.vault = next
  }
  status() {
    const a = this.vault.account
    return {
      plan: !!a?.access,
      email: a?.access ? a.email : '',
      apiKey: !!(this.vault.apiKey || process.env.OPENAI_API_KEY),
      pending: !!(this.pending?.expires > Date.now()),
      message: this.message,
      models: this.models,
      welcome: !!a?.access && !this.vault.welcomed,
    }
  }
  start(origin, newAccount = false) {
    const acc = newAccount ? null : this.vault.account
    const p = (this.pending = {
      state: rand(),
      nonce: rand(),
      verifier: rand(),
      redirect: origin + '/auth/callback',
      expires: Date.now() + 600000,
      client: acc?.client,
      subject: acc?.subject,
    })
    const qs = new URLSearchParams({
      response_type: 'code',
      client_id: p.client || 'dynamic_agent_client',
      ext_agent_host_id: this.vault.host,
      redirect_uri: p.redirect,
      scope: 'openid profile email offline_access resource.invoke ' + planScope,
      resource: api,
      state: p.state,
      nonce: p.nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(p.verifier).digest('base64url'),
    })
    if (!p.client) qs.set('agent_name_hint', 'GROUP WORK')
    else if (acc.email) qs.set('login_hint', acc.email)
    this.message = ''
    return issuer + '/api/accounts/authorize?' + qs
  }
  async finish(params) {
    const p = this.pending
    if (!p || p.expires < Date.now() || p.consumed || params.get('state') !== p.state)
      throw Error('链接已经失效，请从合筌重新登录。')
    p.consumed = true
    try {
      if (params.has('error')) throw Error('此次授权未完成。你可以随时重新登录。')
      const client = params.get('client_id') || p.client,
        code = params.get('code')
      if (!client || client === 'dynamic_agent_client' || (p.client && client !== p.client) || !code)
        throw Error('授权参数不匹配。')
      const t = await exchange({
        grant_type: 'authorization_code',
        client_id: client,
        code,
        code_verifier: p.verifier,
        redirect_uri: p.redirect,
      })
      const jwks = await getJson(issuer + '/.well-known/jwks.json')
      const id = validateId(t.id_token, jwks.keys, client, p.nonce, p.subject)
      const account = credentials(t, {
        client,
        subject: id.sub,
        email: id.email || '已连接',
        idToken: t.id_token,
      })
      if (p !== this.pending) throw Error('这次登录已取消。')
      this.commit({ account })
      this.message = ''
      this.models = []
    } catch (e) {
      this.message = cleanError(e)
      throw e
    } finally {
      if (this.pending === p) this.pending = null
    }
  }
  async disconnect() {
    this.pending = null
    const a = this.vault.account
    if (!a?.access) return
    this.commit({ account: { client: a.client, subject: a.subject } })
    this.models = []
    this.message = ''
    if (!a.refresh) return
    for (let i = 0; i < 2; i++)
      try {
        if (i) await delay(750)
        const discovery = await getJson(issuer + '/.well-known/openid-configuration', {
          signal: AbortSignal.timeout(6000),
        })
        if (new URL(discovery.revocation_endpoint).origin !== issuer) throw Error()
        const r = await fetch(discovery.revocation_endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
          body: new URLSearchParams({
            token: a.refresh,
            token_type_hint: 'refresh_token',
            client_id: a.client,
          }),
        })
        if (r.status === 200) return
      } catch {}
    this.message = '已在本机退出，未确认远端撤销。可在 ChatGPT 设置中断开应用。'
  }
  async token(mode) {
    if (mode === 'api') {
      const key = this.vault.apiKey || process.env.OPENAI_API_KEY
      if (!key) throw Error('请在连接设置中输入 OpenAI API Key，或切换到 ChatGPT 登录。')
      return key
    }
    const a = this.vault.account
    if (!a?.access) throw Error('请先使用 ChatGPT 登录，并授权使用套餐额度。')
    if (a.expiry > Date.now() + 90000) return a.access
    if (!a.refresh) throw Error('授权已过期，请重新登录。')
    if (!this.refreshing)
      this.refreshing = exchange({
        grant_type: 'refresh_token',
        client_id: a.client,
        refresh_token: a.refresh,
      })
        .then((t) => {
          if (this.vault.account !== a) throw Error('连接已变更。')
          const account = credentials(t, a)
          this.commit({ account })
          return account.access
        })
        .finally(() => {
          this.refreshing = null
        })
    return this.refreshing
  }
  async catalog() {
    const token = await this.token('plan')
    const response = await getJson(api + '/models', { headers: { Authorization: 'Bearer ' + token } })
    const models = (response.models || [])
      .filter((m) => m.visibility === 'list' && m.slug)
      .map((m) => ({ id: m.slug, name: m.display_name || m.slug }))
    if (!models.length) throw Error('当前授权没有返回可选模型。请检查 ChatGPT 套餐权限。')
    if (token === this.vault.account?.access) this.models = models
    return models
  }
  async run(cfg, instructions, input, signal, send) {
    const mode = cfg.chatMode,
      token = await this.token(mode)
    let model = cfg.apiModel || 'chat-latest'
    if (mode === 'plan') {
      const models = this.models.length ? this.models : await this.catalog()
      model = models.find((m) => m.id === cfg.planModel)?.id || models[0].id
    }
    signal.throwIfAborted()
    send({ model, stage: '等待回复' })
    const res = await fetch(api + '/responses', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        instructions,
        input: [{ role: 'user', content: input }],
        store: false,
        stream: true,
      }),
      signal,
    })
    if (!res.ok) throw Error('OpenAI ' + res.status + ' · ' + detail(await res.json().catch(() => ({}))))
    return consumeResponses(res.body, send)
  }
}

export async function consumeResponses(stream, send) {
  let pending = '',
    text = ''
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    pending += chunk
    const lines = pending.split('\n')
    pending = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const value = line.slice(5).trim()
      if (!value || value === '[DONE]') continue
      const ev = JSON.parse(value)
      if (['response.failed', 'response.incomplete', 'error'].includes(ev.type))
        throw Error(ev.type === 'response.incomplete' ? '回复提前结束，请重试。' : detail(ev))
      if (ev.type === 'response.output_text.delta' || ev.type === 'response.refusal.delta') {
        text += ev.delta
        send({ delta: ev.delta })
      }
      if (ev.type === 'response.completed') {
        const final =
          ev.response?.output
            ?.flatMap((o) => o.content || [])
            .map((c) => c.text || c.refusal || '')
            .join('') || text
        if (!final.trim()) throw Error('没有收到文字回复。')
        const u = ev.response?.usage
        return {
          text: final,
          usage: u?.total_tokens,
          ...(u?.input_tokens != null
            ? {
                tokens: {
                  input: u.input_tokens,
                  output: u.output_tokens,
                  cached: u.input_tokens_details?.cached_tokens,
                },
              }
            : {}),
        }
      }
    }
  }
  throw Error('响应中断，未收到完成标记。')
}
