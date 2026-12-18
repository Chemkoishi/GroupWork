import { people, ids, provider, bind } from '../shared.mjs'
import { roomNotes } from '../memory.mjs'
import { apiId } from '../models.mjs'
const session = document.querySelector('meta[name=session]').content
async function post(action, params = {}, signal) {
  const r = await fetch('/api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-GroupWork': session },
    body: JSON.stringify(params),
    signal,
  })
  if (!r.ok) throw Error((await r.json()).error || '本机服务连接失败。')
  return r
}
export const api = async (...args) => (await post(...args)).json()
export async function stream(params, signal, onEvent) {
  const r = await post('run', params, signal)
  let buf = ''
  for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buf + chunk).split('\n')
    buf = lines.pop()
    for (const line of lines) {
      if (!line) continue
      const event = JSON.parse(line)
      if (event.error) throw Error(event.error)
      if (event.done) return event
      if (!event.ping) onEvent(event)
    }
  }
  throw Error('连接中断，请重试。')
}
export const useURL = 'https://chatgpt.com/settings/usage'
export const individual = {
  chat: 'ChatGPT',
  codex: 'Codex CLI',
  agy: 'Antigravity CLI',
  gemini: 'Gemini 应用',
}
export const ready = (s, id) => {
  id = provider(id)
  return apiId(id)
    ? !!s.profiles?.find((p) => p.id === id)?.ready
    : id === 'gemini' ||
        (id === 'chat' ? (s.cfg.chatMode === 'plan' ? s.chat.plan : s.chat.apiKey) : !!s.cli[id]?.ready)
}
export const status = (s, id) => {
  id = provider(id)
  if (apiId(id)) {
    const p = s.profiles?.find((x) => x.id === id)
    return !p ? '未配置' : !p.enabled ? '已停用' : p.ready ? (p.local ? '本机模型' : '已配置') : '待填密钥'
  }
  if (id === 'gemini') return s.relay?.paired ? '已配对' : s.relay?.url ? '可扫码' : '手动交接'
  return ready(s, id)
    ? '已连接'
    : s.cli[id]?.checking
      ? '检测中'
      : id === 'chat'
        ? s.cfg.chatMode === 'plan'
          ? '待登录'
          : '待配置'
        : s.cli[id]?.installed
          ? '待登录'
          : '未安装'
}
export const count = (s) => ids.filter((id) => (id === 'gemini' ? s.relay?.paired : ready(s, id))).length
export const stamp = (t) =>
  new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
export const unique = () => crypto.randomUUID()
export const busy = (m) => m.status === 'pending' || m.status === 'running'
export const recover = (ui) =>
  bind({
    ...ui,
    rooms: ui.rooms.map((r) => ({
      ...r,
      messages: r.messages.map((m) => (busy(m) ? { ...m, status: 'stopped' } : m)),
    })),
  })
export function exportChat(room) {
  const memory = roomNotes(room)
    .filter((n) => !n.archived)
    .map((n) => '- [' + n.kind + '] ' + n.text)
    .join('\n')
  const content = [
    '# ' + room.title,
    memory ? '## 会话记忆\n\n' + memory : '',
    ...room.messages.map(
      (m) =>
        '## ' +
        (m.alias || people[m.who]?.name || '我') +
        ' · ' +
        (m.atUnknown ? '原时间未提供' : new Date(m.time).toLocaleString('zh-CN')) +
        '\n\n' +
        m.text +
        (m.file ? '\n\n附件 ' + m.file.name + '\n\n' + m.file.text : '') +
        (m.error ? '\n\n> ' + m.error : ''),
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }))
  link.download = room.title.replace(/[\\/:*?"<>|]/g, '-') + '.md'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}
