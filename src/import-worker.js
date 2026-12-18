import { fileSessions } from './transcripts.mjs'
export { parseText, fileSessions } from './transcripts.mjs'
export { parseProfiles, exportProfiles } from './model-config.mjs'
let sessions = []
async function summarize(s, i) {
  const bytes = new TextEncoder().encode(JSON.stringify([s.sourceId, s.rows]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const key = Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('')
  return {
    id: String(i),
    source: 'file',
    title: s.title,
    at: s.at,
    count: s.rows.length,
    key,
    single: !!s.single,
  }
}
if (typeof self !== 'undefined')
  self.onmessage = async ({ data }) => {
    try {
      if (data.get !== undefined) {
        self.postMessage({ get: data.get, rows: sessions[Number(data.get)].rows })
        return
      }
      const { result, errors } = await fileSessions(data.files, data.provider, (progress) =>
        self.postMessage({ progress }),
      )
      sessions = result
      const list = []
      for (let i = 0; i < sessions.length; i++) list.push(await summarize(sessions[i], i))
      self.postMessage({ list, warning: errors[0] || '' })
    } catch (e) {
      self.postMessage({ error: e.message })
    }
  }
