import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { env, findBin, query, terminate } from './local.mjs'
import { emptyRoot, atomic, read } from './storage.mjs'

const round = (n) => Math.min(100, Math.max(0, Math.round(n * 10) / 10))
const stamp = (t) => (t ? new Date(t).getTime() : null)
export function codexLimits(limits) {
  return [limits?.primary, limits?.secondary]
    .filter((b) => typeof b?.usedPercent === 'number')
    .map((b) => {
      const m = b.windowDurationMins
      return {
        window:
          m === 10080
            ? '每周'
            : m === 1440
              ? '每日'
              : m % 60 === 0
                ? m / 60 + ' 小时'
                : m
                  ? m + ' 分钟'
                  : '当前周期',
        remaining: round(100 - b.usedPercent),
        reset: b.resetsAt ? stamp(b.resetsAt * 1000) : null,
      }
    })
}
export function agyLimits(payload) {
  const groups = payload?.command?.data?.groups || []
  return groups
    .filter((g) => /gemini/i.test(g.name))
    .flatMap((g) =>
      g.buckets
        .filter((b) => typeof b.remaining_fraction === 'number')
        .map((b) => ({
          window: { weekly: '每周', '5h': '5 小时', daily: '每日' }[b.window] || b.name,
          remaining: round(100 * b.remaining_fraction),
          reset: stamp(b.reset_time),
        })),
    )
}
function codex() {
  return new Promise((resolve, reject) => {
    const exe = findBin('codex')
    if (!exe) return reject(Error())
    const p = spawn(exe, ['app-server'], {
      cwd: emptyRoot,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: env(),
      windowsHide: true,
    })
    const timer = setTimeout(() => {
      terminate(p)
      reject(Error())
    }, 22000)
    p.on('error', reject)
    p.once('close', () => {
      clearTimeout(timer)
      reject(Error())
    })
    const send = (method, id, params = {}) => p.stdin.write(JSON.stringify({ method, id, params }) + '\n')
    p.stdin.on('error', () => {})
    createInterface({ input: p.stdout }).on('line', (s) => {
      let m
      try {
        m = JSON.parse(s)
      } catch {
        return
      }
      if (m.id === 1 && !m.error) {
        send('initialized')
        send('account/rateLimits/read', 2)
      }
      if (m.id === 2 || m.error) {
        const result = codexLimits(m.result?.rateLimits)
        p.stdin.end()
        if (result.length) resolve(result)
        else reject(Error())
      }
    })
    send('initialize', 1, { clientInfo: { name: 'groupwork', title: 'GROUP WORK', version: '0.9.2' } })
  })
}
async function agy() {
  const out = await query(findBin('agy'), ['usage', '--json'], 24000)
  return agyLimits(JSON.parse(out))
}
let previous, fetching
export function limits(force = false) {
  if (previous && Date.now() - previous.time < (force ? 15000 : 180000)) return previous
  if (!fetching)
    fetching = Promise.all([codex().catch(() => []), agy().catch(() => [])])
      .then(([codex, agy]) => {
        previous = { codex, agy, time: Date.now() }
        return previous
      })
      .finally(() => {
        fetching = null
      })
  return fetching
}
// Only counts and attribution. No prompts, secrets, model responses, paths or email addresses.
export class Ledger {
  constructor(snapshot) {
    this.entries = read('usage.json', null)
    if (!this.entries) {
      this.entries = []
      for (const room of snapshot.ui.rooms)
        for (const m of room.messages) {
          if (m.status === 'done' && m.who !== 'me') this.add(m.provider || m.who, m.who, m, m.time, false)
        }
      atomic('usage.json', JSON.stringify(this.entries))
    }
  }
  add(provider, who, r, time = Date.now(), flush = true) {
    this.entries.push({
      provider,
      who,
      time,
      total: Number.isFinite(r.usage) ? r.usage : null,
      in: r.tokens?.input,
      out: r.tokens?.output,
      cached: r.tokens?.cached,
    })
    if (flush) atomic('usage.json', JSON.stringify(this.entries))
  }
}
