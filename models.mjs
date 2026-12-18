import { ids, people, makeRoom } from './shared.mjs'

export const protocols = {
  openai: {
    name: 'OpenAI 兼容 · Chat Completions',
    base: 'https://api.openai.com/v1',
    env: 'OPENAI_API_KEY',
  },
  responses: { name: 'OpenAI Responses', base: 'https://api.openai.com/v1', env: 'OPENAI_API_KEY' },
  gemini: {
    name: 'Google Gemini API',
    base: 'https://generativelanguage.googleapis.com/v1beta',
    env: 'GEMINI_API_KEY',
  },
  anthropic: { name: 'Anthropic Messages', base: 'https://api.anthropic.com/v1', env: 'ANTHROPIC_API_KEY' },
}
export const apiId = (id) =>
  typeof id === 'string' && /^api-[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)
export function localURL(url) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}
export function baseURL(value) {
  let url
  try {
    url = new URL(String(value).trim())
  } catch {
    throw Error('请输入有效的 API 基础地址。')
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localURL(url)))
    throw Error('仅本机回环地址可以使用 HTTP，其他地址需用 HTTPS。')
  if (url.username || url.password || url.search || url.hash || url.href.length > 600)
    throw Error('基础地址不能包含用户名、密码、查询参数或片段。')
  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|responses|messages|models)$/, '')
  return url.origin + path
}
const safeModel = /^[a-z0-9][a-z0-9_.:@/-]{0,169}$/i
export function normalizeProfile(row) {
  if (!row || !Object.hasOwn(protocols, row.protocol)) throw Error('未知协议。请选择支持的协议。')
  const protocol = row.protocol,
    model = String(row.model || '')
      .trim()
      .replace(/^models\//, '')
  const address = baseURL(row.base)
  const base =
    new URL(address).pathname === '/' ? address + (protocol === 'gemini' ? '/v1beta' : '/v1') : address
  if (!safeModel.test(model) || model.includes('..') || model.includes('//') || /^sk-/i.test(model))
    throw Error('模型 ID 格式不正确。')
  const name = String(row.name || model).trim()
  if (!/^[\p{L}\p{N} .:_/-]{1,32}$/u.test(name) || /^sk-/i.test(name))
    throw Error('显示名限 1 至 32 个字符，支持中文、字母、数字、空格和 . : _ / -。')
  if (['所有人', '全体成员', 'all', ...ids.flatMap((id) => people[id].alt)].includes(name.toLowerCase()))
    throw Error('名称与已有成员别名冲突，请换一个。')
  const key = String(row.apiKey || '').trim()
  if (key.length > 1024 || /[^\x21-\x7e]/.test(key)) throw Error('密钥格式无效，请检查是否包含换行或空格。')
  if (key.length >= 8 && [name, base, model].some((v) => v.includes(key)))
    throw Error('模型名称、地址或 ID 不能包含密钥。')
  const useEnv = row.useEnv === true
  if (useEnv && base !== protocols[protocol].base)
    throw Error('只允许在官方基础地址读取对应的环境变量。第三方地址请使用独立密钥。')
  if (useEnv && key) throw Error('请选择一种密钥来源。')
  const result = {
    name,
    protocol,
    base,
    model,
    apiKey: key,
    useEnv,
    stream: row.stream !== false,
    enabled: row.enabled !== false,
  }
  if (apiId(row.id)) result.id = row.id
  return result
}
export function withModels(ui, profiles = []) {
  const labels = profiles.map(({ id, name }) => ({ id, name }))
  const known = new Set(labels.map((p) => p.id))
  for (const old of ui.apiModels || [])
    if (!known.has(old.id) && apiId(old.id)) labels.push({ id: old.id, name: old.name })
  const extra = labels
    .filter((m) => !ui.rooms.some((r) => r.id === m.id))
    .map((m) => makeRoom(m.id, m.name, [m.id], true))
  return {
    ...ui,
    apiModels: labels,
    rooms: [
      ...ui.rooms.map((r) => {
        const apiModel = apiId(r.id) && labels.find((x) => x.id === r.id)
        return apiModel && apiModel.name !== r.title ? { ...r, title: apiModel.name } : r
      }),
      ...extra,
    ],
  }
}
