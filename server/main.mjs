import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { ChatGPT } from './chatgpt.mjs'
import { ensureData, read, atomic, cleanError, windows, option, data } from './storage.mjs'
import { folder, external, loginCli, findBin, configureTools, validWorkspace, pickTool } from './local.mjs'
import { probe, geminiModels, runCLI } from './cli.mjs'
import { people, ids, context, initial, upgrade, groupInvariant } from '../shared.mjs'
import { Relay } from './gemini-apps.mjs'
import { Ledger, limits } from './usage.mjs'
import { hydrate, saveSnapshot } from './archives.mjs'
import { visibleProfiles, combineProfiles, runProvider, localModels } from './providers.mjs'
import { apiId, withModels } from '../models.mjs'
import { createFlowService, mergeFlowSave } from './flow-store.mjs'

ensureData()
const desired = Number(option('PORT') || 18763)
let port = Number.isInteger(desired) && desired > 0 && desired < 65536 ? desired : 18763,
  host = '',
  origin = ''
const base = fileURLToPath(new URL('../public/', import.meta.url))
const token = randomBytes(24).toString('hex'),
  gpt = new ChatGPT(),
  sessions = new Map()
const defaults = {
  chatMode: 'plan',
  apiModel: 'chat-latest',
  planModel: '',
  codexModel: '',
  agyModel: '',
  workspace: '',
  roles: {},
}
let cfg = { ...defaults, ...read('config.json', {}) }
if (!cfg.roles || typeof cfg.roles !== 'object') cfg.roles = {}
if (!['plan', 'api'].includes(cfg.chatMode)) cfg.chatMode = 'plan'
let tools = read('tools.json', {}) || {}
configureTools(tools)
const location = () => {
  const path = cfg.workspace || option('WORKSPACE') || ''
  return { workspace: validWorkspace(path) ? path : '', missing: !!path && !validWorkspace(path) }
}
const diagnostics = () => ({
  app: process.platform,
  arch: process.arch,
  node: process.versions.node,
  port,
  data,
  workspaceMissing: location().missing,
  tools: ['codex', 'agy', 'cloudflared'].map((id) => ({
    id,
    path: findBin(id) || '',
    chosen: !!tools[id],
    stale: !!tools[id] && findBin(id) !== tools[id],
  })),
})
let snapshot = read('chats.json', { revision: 0, ui: initial() })
snapshot.ui = upgrade(snapshot.ui)
const relay = new Relay(),
  ledger = new Ledger(snapshot)
let cli = { codex: { checking: true }, agy: { checking: true } },
  checked = 0,
  testing = null,
  models = []
let lastSeen = Date.now(),
  active = false
const profiles = () => visibleProfiles(gpt.vault)
const settings = () => ({
  cfg: { ...cfg, workspace: location().workspace },
  profiles: profiles(),
  chat: gpt.status(),
  cli,
  models,
  windows,
  relay: relay.state(),
  diagnostics: diagnostics(),
})
const persist = (next) => {
  atomic('config.json', JSON.stringify(next))
  cfg = next
}
const need = (bool, msg) => {
  if (!bool) throw Error(msg)
}
const flowService = createFlowService({
  readState: () => snapshot,
  writeState: (value) => {
    snapshot = value
  },
  state: () => ({
    cfg: { ...cfg, workspace: location().workspace },
    profiles: profiles(),
    chat: gpt.status(),
    cli,
  }),
  invoke: async ({ job, member, order, callId, signal }) => {
    const id = member.provider
    const profile = apiId(id) ? gpt.vault.profiles?.find((p) => p.id === id) : null
    need(sessions.size < 9, '同时执行的请求过多，暂停后可继续。')
    if (order.write)
      need(
        job.workspace &&
          job.workspace === location().workspace &&
          ![...sessions.values()].some((x) => x.write),
        '当前项目不可写或已有编辑任务。',
      )
    const timeout = AbortSignal.timeout(610000)
    const combined = AbortSignal.any([signal, timeout])
    sessions.set(callId, { id, flow: job.id, write: order.write })
    try {
      const send = () => {}
      let result
      if (profile) result = await runProvider(profile, order.instructions, order.input, combined, send)
      else if (id === 'chat') result = await gpt.run(cfg, order.instructions, order.input, combined, send)
      else if (id === 'codex' || id === 'agy')
        result = await runCLI(
          id,
          { ...cfg, workspace: job.workspace, agyModel: cfg.agyModel || models[0]?.id },
          order,
          combined,
          send,
        )
      else throw Error('此成员不支持自动协作。')
      try {
        ledger.add(id, member.id, result)
      } catch {
        console.error('无法记录调用用量。')
      }
      return result
    } catch (e) {
      if (timeout.aborted) throw Error('本次调用超时，请核对进展后恢复。')
      throw e
    } finally {
      sessions.delete(callId)
    }
  },
})
const str = (value, max = 180) => {
  need(typeof value === 'string' && value.length <= max, '字段格式或长度不正确。')
  return value.trim()
}
async function check(force) {
  if (testing) return testing
  if (!force && Date.now() - checked < 60000) return
  testing = Promise.all([probe('codex'), probe('agy')])
    .then(async ([codex, agy]) => {
      cli = { codex, agy }
      checked = Date.now()
      if (agy.ready && (!models.length || force)) {
        try {
          models = await geminiModels()
        } catch {
          models = []
        }
      }
    })
    .finally(() => {
      testing = null
    })
  return testing
}
function update(body) {
  const next = { ...cfg, roles: { ...cfg.roles } }
  if (body.chatMode) {
    need(['plan', 'api'].includes(body.chatMode), '未知接入类型。')
    next.chatMode = body.chatMode
  }
  for (const k of ['planModel', 'apiModel', 'codexModel', 'agyModel']) {
    if (!(k in body)) continue
    const v = str(body[k])
    need(!v || /^[a-z0-9][a-z0-9._:/-]*$/i.test(v), '模型名称格式不正确。')
    if (k === 'agyModel' && v) need(/^gemini-[\w.-]+$/i.test(v), '请选择 Gemini 模型。')
    next[k] = v
  }
  for (const id of ids) if (body.roles?.[id] !== undefined) next.roles[id] = str(body.roles[id], 1500)
  if (body.resetDir) next.workspace = ''
  if (typeof body.includeGemini === 'boolean') next.includeGemini = body.includeGemini
  if (typeof body.appContext === 'boolean') next.appContext = body.appContext
  if (body.apiKey) {
    const key = str(body.apiKey, 480)
    need(key.startsWith('sk-') && !/\s/.test(key) && key.length >= 15, '请输入有效的 OpenAI API Key。')
    gpt.commit({ apiKey: key })
  }
  if (body.forgetKey) gpt.commit({ apiKey: null })
  persist(next)
}
function event(res, object) {
  if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(object) + '\n')
}
async function run(body, res) {
  const { id, job } = body
  const profile = apiId(id) ? gpt.vault.profiles?.find((p) => p.id === id) : undefined
  need((ids.includes(id) || profile) && /^[a-f0-9-]{36}$/.test(job) && !sessions.has(job), '请求无效或重复。')
  need(sessions.size < 9, '同时执行的任务过多。')
  const write = body.write === true
  if (write) {
    need(!flowService.writing(), '协作任务已占用项目编辑权限。')
    need(
      id === 'codex' && location().workspace && body.project === location().workspace,
      '需要先指定项目并确认编辑。',
    )
    need(!Array.from(sessions.values()).some((s) => s.write), '已有编辑任务在运行。')
  }
  const prompt = str(body.prompt, 24000)
  need(prompt, '请输入消息。')
  need(
    Array.isArray(body.history) && body.history.length <= 24 && JSON.stringify(body.history).length < 120000,
    '历史记录过长。',
  )
  const file = body.file ? { name: str(body.file.name, 220), text: str(body.file.text, 45000) } : null
  const custom = body.who && body.who !== id
  const who = custom ? str(body.who) : id
  need(!custom || /^role-[a-f0-9-]{36}$/.test(who), '无效角色。')
  const externalOnly = id === 'gemini' && !cfg.appContext && body.allowImportedContext !== true
  const task = context({
    id,
    prompt,
    memory: externalOnly ? '' : str(body.memory || '', 8000),
    role: custom ? str(body.role, 1500) : cfg.roles[id],
    alias: custom ? str(body.alias, 32) : profile?.name || '',
    file,
    history: externalOnly
      ? body.relay
        ? body.history.slice(-Math.min(24, Math.max(1, Number(body.relayCount) || 1)))
        : []
      : body.history,
    write,
    relay: body.relay,
  })
  const ctrl = new AbortController(),
    timeout = AbortSignal.timeout(id === 'gemini' ? 1800000 : 610000)
  const signal = AbortSignal.any([ctrl.signal, timeout])
  sessions.set(job, { ctrl, id, write })
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' })
  const send = (info) => event(res, info)
  res.on('close', () => {
    if (!res.writableEnded) ctrl.abort()
  })
  send({ stage: '准备连接' })
  const tick = setInterval(() => send({ ping: true }), 15000)
  try {
    const result = profile
      ? await runProvider(profile, task.instructions, task.input, signal, send)
      : id === 'chat'
        ? await gpt.run(cfg, task.instructions, task.input, signal, send)
        : id === 'gemini'
          ? await relay.wait(job, task.instructions + '\n\n' + task.input, signal, send)
          : await runCLI(
              id,
              { ...cfg, workspace: location().workspace, agyModel: cfg.agyModel || models[0]?.id },
              { ...task, write },
              signal,
              send,
            )
    try {
      ledger.add(id, who, result)
    } catch {
      send({ stage: '用量记录未写入' })
    }
    send({ ...result, done: true })
  } catch (e) {
    const error = timeout.aborted
      ? '等待超时，请缩小任务后重试。'
      : ctrl.signal.aborted
        ? '已停止'
        : cleanError(e)
    send({ error })
  } finally {
    sessions.delete(job)
    clearInterval(tick)
    res.end()
  }
}
const reply = (res, payload, status = 200, type = 'application/json; charset=utf-8') => {
  res.writeHead(status, { 'Content-Type': type })
  res.end(typeof payload === 'string' || Buffer.isBuffer(payload) ? payload : JSON.stringify(payload))
}
async function bodyJSON(req, max) {
  let bytes = 0,
    buf = []
  for await (const chunk of req) {
    bytes += chunk.length
    need(bytes <= max, '内容过长，请导出并清理较早的会话。')
    buf.push(chunk)
  }
  return JSON.parse(Buffer.concat(buf).toString('utf8') || '{}')
}
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
}
const assets = {
  'import-worker.js': 'text/javascript; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'app.css': 'text/css; charset=utf-8',
  ...Object.fromEntries(
    ['logo', 'chat', 'codex', 'agy', 'gemini', 'antigravity'].map((x) => [x + '.svg', 'image/svg+xml']),
  ),
}
async function handler(req, res) {
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
  if (req.headers.host !== host || !req.url.startsWith('/') || req.url.startsWith('//'))
    return reply(res, {}, 403)
  const url = new URL(req.url, origin),
    path = url.pathname,
    asset = path.slice(1)
  if (req.method === 'GET') {
    if (path === '/health') return reply(res, { app: 'groupwork', version: '0.9.2', active: sessions.size })
    if (path === '/auth/callback') {
      let ok = true
      try {
        await gpt.finish(url.searchParams)
        persist({ ...cfg, chatMode: 'plan', planModel: '' })
        gpt.catalog().catch(() => {})
      } catch {
        ok = false
      }
      const text = ok ? '已连接 ChatGPT' : '未完成授权'
      return reply(
        res,
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>合筌</title><body style="font:16px system-ui;text-align:center;padding:14vh 12px;color:#18342f"><img src="/logo.svg" width="48"><h2>' +
          text +
          '</h2><p>可以关闭此页，返回合筌查看连接状态。</p><a href="/" style="color:#116e5b">打开合筌</a></body></html>',
        ok ? 200 : 400,
        'text/html; charset=utf-8',
      )
    }
    if (path === '/')
      return reply(
        res,
        readFileSync(join(base, 'index.html'), 'utf8').replace('__SESSION__', token),
        200,
        'text/html; charset=utf-8',
      )
    if (Object.hasOwn(assets, asset)) return reply(res, readFileSync(join(base, asset)), 200, assets[asset])
    return reply(res, {}, 404)
  }
  if (
    req.method !== 'POST' ||
    req.headers.origin !== origin ||
    req.headers['x-groupwork'] !== token ||
    !req.headers['content-type']?.startsWith('application/json')
  )
    return reply(res, { error: '本机连接已变更，请刷新页面。' }, 403)
  active = true
  lastSeen = Date.now()
  const b = await bodyJSON(req, path === '/api/save' ? 32 * 1024 * 1024 : 480000)
  switch (path) {
    case '/api/start': {
      check(false)
      const { flows, ...session } = hydrate(snapshot)
      return reply(res, { ...session, ui: withModels(session.ui, profiles()), ...settings() })
    }
    case '/api/import-list': {
      const { codexList, agyList } = await import('./native-history.mjs')
      need(['codex', 'agy'].includes(b.provider), '不支持此本机来源。')
      return reply(res, b.provider === 'codex' ? { items: codexList() } : agyList())
    }
    case '/api/import-read': {
      const { nativeMessages } = await import('./native-history.mjs')
      return reply(res, { rows: nativeMessages(b.source, b.id) })
    }
    case '/api/flow-state':
      return reply(res, { updates: flowService.changes(b.since) })
    case '/api/flow-start':
    case '/api/flow-control': {
      if (path === '/api/flow-start' || b.action === 'resume') {
        await check(false)
        const write = path === '/api/flow-start' ? b.write : snapshot.flows?.[b.roomId]?.write
        if (write)
          need(
            !flowService.writing() && ![...sessions.values()].some((x) => x.write),
            '已有任务占用写入权限。',
          )
      }
      if (path === '/api/flow-start') flowService.start(b)
      else flowService.control(b)
      return reply(res, { updates: flowService.changes(b.since) })
    }
    case '/api/status':
      return reply(res, settings())
    case '/api/profiles': {
      need(![...sessions.values()].some((v) => apiId(v.id)), '请等 API 模型完成回复后再修改配置。')
      const next = combineProfiles(
        gpt.vault.profiles || [],
        b.items,
        snapshot.ui.personas.map((p) => p.name),
      )
      gpt.commit({ profiles: next })
      break
    }
    case '/api/local-models':
      return reply(res, { items: await localModels(b.port) })
    case '/api/tool-path': {
      need(['codex', 'agy', 'cloudflared'].includes(b.id), '不支持的程序。')
      if (b.reset) delete tools[b.id]
      else {
        const path = await pickTool(b.id)
        if (!path) break
        tools[b.id] = path
      }
      atomic('tools.json', JSON.stringify(tools))
      configureTools(tools)
      await check(true)
      break
    }
    case '/api/usage':
      return reply(res, { entries: ledger.entries })
    case '/api/limits':
      return reply(res, await limits(!!b.force))
    case '/api/relay-open':
      await relay.open(b.until)
      break
    case '/api/relay-close':
      relay.close()
      break
    case '/api/relay-revoke':
      relay.revoke()
      break
    case '/api/relay-pair':
      return reply(res, relay.pairCode())
    case '/api/relay-task':
      return reply(res, relay.task(b.job))
    case '/api/relay-answer':
      relay.localReply(b.job, b.answer)
      return reply(res, { ok: true })
    case '/api/ping':
      return reply(res, { revision: snapshot.revision })
    case '/api/probe':
      await check(true)
      return reply(res, settings())
    case '/api/save': {
      if (b.revision !== snapshot.revision)
        return reply(res, { error: '另一窗口更新了记录。请刷新后继续。' }, 409)
      const labels = withModels({ rooms: [], apiModels: snapshot.ui.apiModels }, profiles()).apiModels
      const available = [...ids, ...labels.map((x) => x.id)]
      need(
        Array.isArray(b.ui?.personas) &&
          b.ui.personas.every(
            (p) =>
              /^role-[a-f0-9-]{36}$/.test(p.id) &&
              available.includes(p.provider) &&
              str(p.name, 32) &&
              str(p.role, 1500),
          ),
        '角色数据不完整，请刷新后再试。',
      )
      if (labels.length) b.ui.apiModels = labels
      else delete b.ui.apiModels
      const members = new Set([...available, ...b.ui.personas.map((p) => p.id)])
      need(
        b.ui?.rooms?.length &&
          b.ui.rooms.every(
            (r) => r.members?.length && r.members.every((k) => members.has(k)) && Array.isArray(r.messages),
          ),
        '无效会话。',
      )
      need(groupInvariant(b.ui), '群聊和角色的关联不一致，请重新加载。')
      const merged = mergeFlowSave(snapshot, b.ui)
      snapshot = saveSnapshot({ ...snapshot, flows: merged.flows }, merged.ui)
      return reply(res, { revision: snapshot.revision })
    }
    case '/api/config':
      update(b)
      break
    case '/api/folder': {
      const chosen = await folder()
      if (chosen && existsSync(chosen) && statSync(chosen).isDirectory())
        persist({ ...cfg, workspace: chosen })
      break
    }
    case '/api/login': {
      if (b.id === 'chat') {
        need(!gpt.vault.account?.access, '请先断开当前登录。')
        external(gpt.start(origin, !!b.fresh))
      } else {
        need(['codex', 'agy'].includes(b.id), '未知成员。')
        loginCli(b.id)
      }
      break
    }
    case '/api/cancel-login':
      gpt.pending = null
      break
    case '/api/logout':
      if ([...sessions.values()].some((s) => s.flow && s.id === 'chat'))
        throw Error('请先暂停使用 ChatGPT 的自动协作。')
      for (const s of sessions.values()) if (s.id === 'chat') s.ctrl?.abort()
      await gpt.disconnect()
      persist({ ...cfg, planModel: '' })
      break
    case '/api/welcomed':
      gpt.commit({ welcomed: true })
      break
    case '/api/models':
      await gpt.catalog()
      break
    case '/api/run':
      return run(b, res)
    case '/api/stop':
      sessions.get(b.job)?.ctrl?.abort()
      return reply(res, { ok: true })
    case '/api/exit':
      need(!sessions.size && !flowService.active(), '请先暂停自动协作或停止正在生成的回复。')
      relay.close()
      reply(res, { ok: true })
      setTimeout(() => process.exit(0), 300)
      return
    default:
      return reply(res, {}, 404)
  }
  reply(res, settings())
}
const server = createServer((req, res) =>
  handler(req, res).catch((e) => {
    if (!res.headersSent) reply(res, { error: cleanError(e) }, 400)
    else res.end()
  }),
)
server.requestTimeout = 45000
let tries = 0
function listen() {
  host = '127.0.0.1:' + port
  origin = 'http://' + host
  server.listen(port, '127.0.0.1')
}
server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE') {
    const running = await fetch(origin + '/health', { signal: AbortSignal.timeout(1200), redirect: 'error' })
      .then((r) => r.json())
      .catch(() => null)
    if (running?.app === 'groupwork') {
      if (process.argv.includes('--open')) external(origin, true)
      console.log('合筌已在运行 ' + origin)
      return
    }
  }
  if (['EADDRINUSE', 'EACCES'].includes(e.code) && !option('PORT') && ++tries < 16) {
    port++
    listen()
    return
  }
  console.error('无法启动合筌，请检查端口 ' + port + '。')
  process.exitCode = 1
})
server.on('listening', () => {
  console.log('合筌 ' + origin)
  check(false)
  if (process.argv.includes('--open')) external(origin, true)
  setInterval(() => {
    if (
      option('KEEP_ALIVE') ||
      sessions.size ||
      flowService.active() ||
      gpt.status().pending ||
      relay.channel ||
      relay.ctrl
    )
      return
    if (Date.now() - lastSeen > (active ? 900000 : 14400000)) process.exit(0)
  }, 60000).unref()
})
listen()
process.once('exit', () => relay.close())
for (const sig of ['SIGTERM', 'SIGINT'])
  process.once(sig, () => {
    flowService.pauseAll()
    relay.close()
    process.exit(0)
  })
