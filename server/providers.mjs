import { randomUUID } from 'node:crypto'
import { protocols, normalizeProfile, localURL, apiId } from '../models.mjs'
import { consumeResponses } from './chatgpt.mjs'

function credential(p) {
  if (!p.useEnv) return p.apiKey || ''
  const info = protocols[p.protocol]
  return p.base === info.base ? process.env[info.env] || '' : ''
}
export function visibleProfiles(vault) {
  return (vault.profiles || []).map((p) => {
    const { id, protocol, name, model, base, enabled, stream, useEnv } = p
    const local = localURL(new URL(base))
    return {
      id,
      protocol,
      name,
      model,
      base,
      enabled,
      stream,
      useEnv,
      local,
      hasKey: !!p.apiKey,
      ready: enabled && (local || !!credential(p)),
    }
  })
}
export function combineProfiles(previous, updates, reserved = []) {
  if (!Array.isArray(updates) || !updates.length || updates.length > 80)
    throw Error('请一次选择 1 至 80 条模型配置。')
  const next = [...previous]
  for (const raw of updates) {
    const row = normalizeProfile(raw)
    const index = next.findIndex((p) => p.id === row.id)
    if (raw.id && index < 0) throw Error('待编辑的配置已不存在。')
    const name = row.name.toLowerCase()
    if (
      reserved.some((x) => x.toLowerCase() === name) ||
      next.some((p) => p.id !== row.id && p.name.toLowerCase() === name)
    )
      throw Error('模型显示名与配置或角色重名，请改名后重试。')
    if (index === -1) {
      next.push({ ...row, id: 'api-' + randomUUID() })
    } else {
      const old = next[index]
      if (!row.useEnv && !row.apiKey && !raw.clearKey && old.apiKey) {
        if (row.base !== old.base || row.protocol !== old.protocol)
          throw Error('地址或协议已变更。请重新输入密钥或先清除旧密钥。')
        row.apiKey = old.apiKey
      }
      next[index] = row
    }
  }
  return next
}
export function makeRequest(profile, instructions, input) {
  const p = normalizeProfile(profile),
    key = credential(p),
    stream = p.stream
  if (!p.enabled) throw Error('这个模型已停用。')
  if (!key && !localURL(new URL(p.base))) throw Error('缺少该模型的独立 API 密钥。')
  const headers = {
    'Content-Type': 'application/json',
    Accept: stream ? 'text/event-stream, application/json' : 'application/json',
  }
  let url = p.base,
    body
  if (p.protocol === 'gemini') {
    url +=
      '/models/' +
      encodeURIComponent(p.model) +
      (stream ? ':streamGenerateContent?alt=sse' : ':generateContent')
    if (key) headers['x-goog-api-key'] = key
    body = {
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: 'user', parts: [{ text: input }] }],
    }
  } else if (p.protocol === 'anthropic') {
    url += '/messages'
    headers['anthropic-version'] = '2023-06-01'
    if (key) headers['x-api-key'] = key
    body = {
      model: p.model,
      system: instructions,
      messages: [{ role: 'user', content: input }],
      max_tokens: 4096,
      stream,
    }
  } else {
    if (key) headers.Authorization = 'Bearer ' + key
    if (p.protocol === 'responses') {
      url += '/responses'
      body = { model: p.model, instructions, input, store: false, stream }
    } else {
      url += '/chat/completions'
      body = {
        model: p.model,
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: input },
        ],
        stream,
      }
      if (stream && p.base === protocols.openai.base) body.stream_options = { include_usage: true }
    }
  }
  return { url, headers, body }
}
function content(type, event) {
  if (type === 'gemini')
    return (
      event.candidates?.[0]?.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text || '')
        .join('') || ''
    )
  if (type === 'anthropic') {
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta')
      return event.delta.text || ''
    if (event.content_block?.type === 'text') return event.content_block.text || ''
    return (
      event.content
        ?.filter((x) => x.type === 'text')
        .map((x) => x.text)
        .join('') || ''
    )
  }
  if (type === 'responses')
    return (
      event.output_text ||
      event.output
        ?.flatMap((x) => x.content || [])
        .map((x) => x.text || x.refusal || '')
        .join('') ||
      ''
    )
  const c = event.choices?.[0]
  const parts = c?.delta?.content ?? c?.message?.content ?? c?.text
  return typeof parts === 'string'
    ? parts
    : Array.isArray(parts)
      ? parts.map((x) => x.text || '').join('')
      : ''
}
function usageOf(u) {
  const input = u.promptTokenCount ?? u.prompt_tokens ?? u.input_tokens,
    output = u.candidatesTokenCount ?? u.completion_tokens ?? u.output_tokens
  const cached =
    u.cachedContentTokenCount ??
    u.prompt_tokens_details?.cached_tokens ??
    u.input_tokens_details?.cached_tokens ??
    u.cache_read_input_tokens
  return {
    usage:
      u.totalTokenCount ??
      u.total_tokens ??
      (Number.isFinite(input) && Number.isFinite(output) ? input + output : undefined),
    tokens: { input, output, cached },
  }
}
export async function readAnswer(res, type, send) {
  if (!res.ok) {
    await res.body?.cancel()
    const tip =
      {
        401: '请检查密钥。',
        403: '请检查权限与可用地区。',
        404: '请核对地址和模型 ID。',
        429: '请检查额度或稍后再试。',
      }[res.status] || '请核对协议和基础地址。'
    throw Error('模型 API 返回 HTTP ' + res.status + '，' + tip)
  }
  if (!res.body) throw Error('模型没有返回响应体。')
  const stream = res.headers.get('content-type')?.includes('text/event-stream')
  if (stream && type === 'responses') {
    try {
      return await consumeResponses(res.body, send)
    } catch {
      throw Error('Responses 流未正常完成，请检查地址、模型或额度。')
    }
  }
  let text = '',
    usage = {},
    finished = !stream
  function add(e) {
    if (e.error || e.type === 'error' || e.status === 'failed')
      throw Error('模型 API 返回错误，请检查密钥、模型、用量和接口协议。')
    const delta = content(type, e)
    if (delta) {
      if (typeof delta !== 'string' || text.length + delta.length > 2000000)
        throw Error('回复过长或格式无效。')
      text += delta
      if (stream) send({ delta })
    }
    Object.assign(usage, e.message?.usage, e.usage, e.usageMetadata)
    if (e.type === 'message_stop' || e.candidates?.[0]?.finishReason || e.choices?.[0]?.finish_reason)
      finished = true
  }
  if (stream) {
    let buf = ''
    const line = (value) => {
      if (!value.startsWith('data:')) return
      const chunk = value.slice(5).trim()
      if (chunk === '[DONE]') {
        finished = true
        return
      }
      if (!chunk) return
      let e
      try {
        e = JSON.parse(chunk)
      } catch {
        throw Error('无法解析流式响应，请检查协议或关闭流式输出。')
      }
      add(e)
    }
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      const rows = (buf + chunk).split('\n')
      buf = rows.pop()
      if (buf.length > 4000000) throw Error('响应格式无效。')
      for (const row of rows) line(row)
    }
    line(buf)
  } else {
    const json = await res.json().catch(() => {
      throw Error('接口没有返回 JSON，请检查地址。')
    })
    for (const item of Array.isArray(json) ? json : [json]) add(item)
  }
  if (!finished) throw Error('流式连接提前结束。')
  if (!text.trim()) throw Error('未收到可展示的文本，请检查模型是否支持此协议。')
  return { text, ...usageOf(usage) }
}
export async function runProvider(p, instructions, input, signal, send) {
  if (!p || !apiId(p.id)) throw Error('请先配置 API 模型。')
  const request = makeRequest(p, instructions, input)
  send({ stage: '请求模型', model: p.model })
  let res
  try {
    res = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      redirect: 'error',
      signal,
    })
  } catch {
    throw Error('无法连接模型服务。请检查网络和基础地址，不支持重定向。')
  }
  return readAnswer(res, p.protocol, send)
}
export async function localModels(port) {
  if (![11434, 1234].includes(port)) throw Error('仅支持本机 Ollama 或 LM Studio 的标准端口。')
  const base = 'http://127.0.0.1:' + port + '/v1'
  const res = await fetch(base + '/models', { signal: AbortSignal.timeout(4500), redirect: 'error' }).catch(
    () => null,
  )
  if (!res?.ok) throw Error('未检测到本地服务。请先启动对应的模型服务。')
  const payload = await res.json().catch(() => null)
  const list = Array.isArray(payload?.data) ? payload.data : []
  return list
    .filter((x) => typeof x?.id === 'string')
    .slice(0, 80)
    .map((x) => ({ protocol: 'openai', base, model: x.id, name: x.id.slice(0, 32) }))
}
