import { parse as parseToml } from 'smol-toml'
import { protocols, baseURL } from '../models.mjs'

const types = {
  openai: 'openai',
  'openai-compatible': 'openai',
  openai_compatible: 'openai',
  chat: 'openai',
  'chat-completions': 'openai',
  'openai-chat': 'openai',
  'openai-completions': 'openai',
  responses: 'responses',
  'openai-responses': 'responses',
  gemini: 'gemini',
  google: 'gemini',
  'google-generative-ai': 'gemini',
  anthropic: 'anthropic',
  'anthropic-messages': 'anthropic',
  ollama: 'openai',
  lmstudio: 'openai',
  deepseek: 'openai',
  groq: 'openai',
  openrouter: 'openai',
}
const defaults = {
  ollama: 'http://127.0.0.1:11434/v1',
  lmstudio: 'http://127.0.0.1:1234/v1',
  deepseek: 'https://api.deepseek.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
}
function expand(row) {
  if (!row || typeof row !== 'object') return []
  const service = String(
    row.protocol || row.wire_api || row.api || row.provider || row.type || 'openai',
  ).toLowerCase()
  const protocol = Object.hasOwn(types, service) ? types[service] : null
  if (!protocol) throw Error('文件包含未支持的协议。可使用示例 JSON 指定 protocol。')
  const p = protocols[protocol]
  let base = baseURL(
    row.base ??
      row.baseURL ??
      row.baseUrl ??
      row.base_url ??
      row.apiBase ??
      row.api_base ??
      row.endpoint ??
      row.url ??
      row.options?.baseURL ??
      defaults[service] ??
      p.base,
  )
  if (new URL(base).pathname === '/') base += protocol === 'gemini' ? '/v1beta' : '/v1'
  const raw =
    row.apiKey ??
    row.api_key ??
    row.key ??
    row.token ??
    row.options?.apiKey ??
    row.experimental_bearer_token ??
    ''
  const ref = typeof raw === 'string' && (/^\$\{?[A-Za-z_][\w]*\}?$/.test(raw) || /^<[^>]+>$/.test(raw))
  const apiKey = !ref && typeof raw === 'string' ? raw : ''
  const useEnv =
    !apiKey &&
    base === p.base &&
    (row.useEnv === true || row.env_key === p.env || (ref && raw.includes(p.env)))
  const supplied = row.models
  let models = Array.isArray(supplied)
    ? supplied
    : supplied && typeof supplied === 'object'
      ? Object.entries(supplied).map(([id, m]) => ({ id, ...(m || {}) }))
      : [row.model ?? row.modelId ?? row.model_id ?? row.id]
  return models
    .filter(Boolean)
    .map((entry) => {
      const model = String(
        typeof entry === 'string' ? entry : entry.model || entry.id || entry.name || '',
      ).replace(/^models\//, '')
      const label =
        entry.name || entry.displayName || (models.length === 1 ? row.name || row.displayName : '') || model
      return {
        name: String(label).slice(0, 32),
        protocol,
        base,
        model,
        apiKey,
        useEnv,
        enabled: row.enabled !== false,
        stream: row.stream !== false,
      }
    })
    .filter((x) => x.model)
}
function envRows(env) {
  return [
    ['OPENAI', 'openai'],
    ['ANTHROPIC', 'anthropic'],
    ['GEMINI', 'gemini'],
    ['GOOGLE', 'gemini'],
  ].flatMap(([prefix, protocol]) => {
    const model =
      env[prefix + '_MODEL'] || env[prefix + '_MODEL_ID'] || (prefix === 'OPENAI' ? env.MODEL : '')
    if (!model) return []
    return expand({
      model,
      protocol: env[prefix + '_PROTOCOL'] || protocol,
      base: env[prefix + '_BASE_URL'] || undefined,
      apiKey: env[prefix + '_API_KEY'] || env[prefix + '_AUTH_TOKEN'],
    })
  })
}
function decode(raw, file) {
  const text = raw.trim().replace(/^\uFEFF/, '')
  if (!text) throw Error('请选择配置文件。')
  if (/\.toml$/i.test(file)) {
    try {
      return parseToml(text)
    } catch {
      throw Error('无法解析 TOML，请检查文件格式。')
    }
  }
  if (/^[\[{]/.test(text)) {
    try {
      return JSON.parse(text)
    } catch {
      throw Error('无法解析 JSON，请检查格式。')
    }
  }
  const env = Object.create(null)
  for (const line of text.split(/\r?\n/)) {
    const pair = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!pair) continue
    env[pair[1]] = pair[2].replace(/\s+#.*$/, '').replace(/^(["'])(.*)\1$/, '$2')
  }
  return { env }
}
export function parseProfiles(raw, file = 'import.json') {
  if (raw.length > 1000000) throw Error('配置文件不能超过 1 MB。')
  const obj = decode(raw, file)
  if (!obj || typeof obj !== 'object') throw Error('配置必须包含模型和接口。')
  let result = []
  if (Array.isArray(obj)) result = obj.flatMap(expand)
  else if (obj.env) result = envRows(obj.env)
  else if (obj.model_providers) {
    const node = obj.model_providers[obj.model_provider]
    if (!node) throw Error('config.toml 缺少当前 model_provider 的设置。')
    result = expand({ ...node, protocol: node.wire_api || 'responses', model: obj.model })
  } else if (obj.providers || obj.models?.providers || (obj.provider && typeof obj.provider === 'object')) {
    const providers = obj.providers || obj.models?.providers || obj.provider
    result = Array.isArray(providers)
      ? providers.flatMap(expand)
      : Object.entries(providers).flatMap(([id, p]) =>
          expand({ ...p.options, ...p, provider: p.provider || (types[id] && id) || 'openai' }),
        )
  } else if (obj.profiles || obj.connections) result = (obj.profiles || obj.connections).flatMap(expand)
  else if (
    Array.isArray(obj.models) &&
    obj.models.some((x) => x?.base || x?.baseURL || x?.baseUrl || x?.base_url || x?.protocol)
  ) {
    const { models, ...common } = obj
    result = models.flatMap((x) => expand({ ...common, ...(typeof x === 'string' ? { model: x } : x) }))
  } else if (obj.OPENAI_MODEL || obj.GEMINI_MODEL || obj.ANTHROPIC_MODEL) result = envRows(obj)
  else result = expand(obj)
  if (!result.length) throw Error('没有识别到模型 ID。请使用带 model 的 JSON、.env 或 Codex config.toml。')
  if (result.length > 80) throw Error('请按每批 80 个以内分开导入。')
  return result
}
export const exportProfiles = (profiles) =>
  JSON.stringify(
    {
      version: 1,
      profiles: profiles.map(({ name, model, base, protocol, stream, enabled, useEnv }) => ({
        name,
        model,
        baseURL: base,
        protocol,
        stream,
        enabled,
        useEnv: !!useEnv,
      })),
    },
    null,
    2,
  )
