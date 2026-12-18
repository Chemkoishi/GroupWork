import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { parseProfiles, exportProfiles } from '../public/import-worker.js'
import { withModels, baseURL, normalizeProfile } from '../models.mjs'
import { initial, bind, ids, mentions } from '../shared.mjs'
import {
  makeRequest,
  combineProfiles,
  visibleProfiles,
  runProvider,
  readAnswer,
} from '../server/providers.mjs'
import { configureTools, findBin, validWorkspace } from '../server/local.mjs'

const token = randomBytes(24).toString('hex')
const def = {
  name: '小模型',
  base: 'https://example.org/v1',
  model: 'demo-1',
  protocol: 'openai',
  apiKey: token,
}
test('配置格式，密钥导出和批量校验', () => {
  const cfg = JSON.stringify({
    providers: [{ protocol: 'openai', baseUrl: def.base, api_key: token, models: ['one', 'two'] }],
  })
  const rows = parseProfiles(cfg)
  assert.equal(rows.length, 2)
  const profiles = combineProfiles([], rows)
  assert.equal(profiles[1].apiKey, token)
  const view = visibleProfiles({ profiles })
  assert.equal(
    view.every((p) => p.ready),
    true,
  )
  assert.equal(JSON.stringify(view).includes(token), false)
  const text = exportProfiles(profiles)
  assert.equal(text.includes(token), false)
  assert.deepEqual(
    parseProfiles(text).map((p) => p.model),
    ['one', 'two'],
  )
  assert.throws(() => combineProfiles(profiles, [def, { ...def, name: 'one' }]), /重名/)
  assert.equal(profiles.length, 2)
})
test('解析 .env、Codex 配置、OpenAI 兼容服务和多模型配置', () => {
  const env = parseProfiles(
    'OPENAI_MODEL=test\nOPENAI_BASE_URL=https://example.org/v1\nOPENAI_API_KEY=' + token,
    '.env',
  )
  assert.equal(env[0].apiKey, token)
  const toml = parseProfiles(
    'model = "chat-x"\nmodel_provider="p"\n[model_providers.p]\nname="本地"\nwire_api="responses"\nbase_url="http://localhost:11434/v1"\n',
    'config.toml',
  )
  assert.equal(toml[0].protocol, 'responses')
  assert.equal(toml[0].model, 'chat-x')
  assert.equal(toml[0].base, 'http://localhost:11434/v1')
  const profiles = parseProfiles(
    JSON.stringify({
      models: {
        providers: {
          p: { api: 'openai-completions', baseUrl: def.base, models: [{ id: 'a' }, { id: 'b' }] },
        },
      },
    }),
  )
  assert.deepEqual(
    profiles.map((x) => x.name),
    ['a', 'b'],
  )
  assert.throws(() => parseProfiles('{"apiKey": "x"'), /JSON/)
})
test('密钥绑定目标地址，避免误用环境变量和明文外部地址', () => {
  for (const bad of [
    'http://example.net',
    'https://a:b@example.net/v1',
    'https://example.net/?key=a',
    'file:///x',
  ])
    assert.throws(() => baseURL(bad))
  assert.equal(baseURL('https://example.org/v1/chat/completions/'), def.base)
  assert.throws(() => normalizeProfile({ ...def, apiKey: '', useEnv: true }))
  const original = combineProfiles([], [def])
  assert.throws(() =>
    combineProfiles(original, [{ ...original[0], apiKey: '', base: 'https://example.net/v1' }]),
  )
  assert.equal(combineProfiles(original, [{ ...original[0], apiKey: '', clearKey: true }])[0].apiKey, '')
})
test('新增 API 成员可单独点名，不会收到已有群聊', () => {
  const profiles = combineProfiles([], [def])
  const ui = bind(withModels(initial(), profiles))
  assert.equal(ui.rooms.find((x) => !x.dm).members.includes(profiles[0].id), false)
  assert.equal(ui.rooms.find((r) => r.id === profiles[0].id).dm, true)
  assert.deepEqual(mentions('@小模型 回答', [...ids, profiles[0].id]), [profiles[0].id])
  bind(initial())
})
test('四种接口的请求路径、独立凭据、流式增量和用量', async (t) => {
  const server = createServer(async (req, res) => {
    let data = ''
    for await (const b of req) data += b
    const b = JSON.parse(data)
    const api = req.url,
      isGoogle = api.includes(':streamGenerateContent'),
      isAnthropic = api.endsWith('/messages')
    const key = isGoogle
      ? req.headers['x-goog-api-key']
      : isAnthropic
        ? req.headers['x-api-key']
        : req.headers.authorization?.slice(7)
    if (key !== token || !JSON.stringify(b).includes('问题') || !JSON.stringify(b).includes('说明')) {
      res.writeHead(403)
      res.end()
      return
    }
    let events
    if (isGoogle)
      events = [
        {
          candidates: [
            { content: { parts: [{ text: 'skip', thought: true }, { text: '收到' }] }, finishReason: 'STOP' },
          ],
          usageMetadata: { totalTokenCount: 5 },
        },
      ]
    else if (isAnthropic)
      events = [
        { type: 'message_start', message: { usage: { input_tokens: 3 } } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: '收到' } },
        { type: 'message_delta', usage: { output_tokens: 2 } },
        { type: 'message_stop' },
      ]
    else if (api.endsWith('/responses'))
      events = [
        { type: 'response.output_text.delta', delta: '收到' },
        { type: 'response.completed', response: { usage: { total_tokens: 5 } } },
      ]
    else
      events = [
        { choices: [{ delta: { content: '收到' }, finish_reason: 'stop' }], usage: { total_tokens: 5 } },
      ]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(events.map((v) => 'data: ' + JSON.stringify(v) + '\n\n').join(''))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  for (const [protocol, suffix] of [
    ['gemini', '/models/demo-1:streamGenerateContent?alt=sse'],
    ['openai', '/chat/completions'],
    ['anthropic', '/messages'],
    ['responses', '/responses'],
  ]) {
    const [p] = combineProfiles(
      [],
      [{ ...def, protocol, base: 'http://127.0.0.1:' + server.address().port + '/v1' }],
    )
    const request = makeRequest(p, '说明', '问题')
    assert.ok(request.url.endsWith(suffix))
    const events = []
    const result = await runProvider(p, '说明', '问题', AbortSignal.timeout(7000), (e) => events.push(e))
    assert.equal(events.at(-1).delta, '收到')
    assert.equal(result.text, '收到')
    assert.equal(result.usage, 5)
  }
})
test('普通 JSON 回复、中断的流与错误脱敏', async () => {
  const result = await readAnswer(
    Response.json({ choices: [{ message: { content: '完成' } }] }),
    'openai',
    () => {},
  )
  assert.equal(result.text, '完成')
  await assert.rejects(
    readAnswer(
      new Response('data: {"choices":[]}\n', { headers: { 'content-type': 'text/event-stream' } }),
      'openai',
      () => {},
    ),
    /提前/,
  )
  await assert.rejects(
    readAnswer(new Response(token, { status: 401 }), 'openai', () => {}),
    (e) => !e.message.includes(token),
  )
})
test('明确的本机程序位置优先，失效时回退', () => {
  configureTools({ agy: process.execPath })
  assert.equal(findBin('agy'), process.execPath)
  configureTools({ agy: 'no-such-relative-path.exe' })
  assert.notEqual(findBin('agy'), 'no-such-relative-path.exe')
  configureTools()
  assert.equal(validWorkspace('nonexistent'), false)
  assert.equal(validWorkspace(process.cwd()), true)
})
