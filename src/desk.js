import { useState, useRef, useEffect } from 'react'
import { api, recover, stream, unique, busy, ready } from './client.js'
import { roleHistory, roleFeed, bind, provider, people } from '../shared.mjs'
import { memoryFor } from '../memory.mjs'
import { applyDelta, automatic } from '../workflow.mjs'

export function useDesk() {
  const [ui, render] = useState(null),
    [s, update] = useState(null)
  const [failure, fail] = useState(''),
    [toast, info] = useState('')
  const data = useRef(null),
    rev = useRef(0),
    timer = useRef(),
    notifyTimer = useRef(),
    queue = useRef(Promise.resolve()),
    jobs = useRef(new Map())
  const archived = useRef(new Set())
  function positions() {
    return Object.fromEntries(
      (data.current?.rooms || []).filter((r) => r.flowSeq).map((r) => [r.id, r.flowSeq]),
    )
  }
  function receive({ updates }) {
    if (!updates?.length || !data.current) return
    const rooms = data.current.rooms.map((r) =>
      applyDelta(
        r,
        updates.find((x) => x.id === r.id),
      ),
    )
    render((data.current = { ...data.current, rooms }))
  }
  async function collaborate(roomId, action, params = {}) {
    if (action === 'start') {
      if (jobs.current.has(roomId)) throw Error('请等待群聊当前回复结束。')
      if (!(await persist())) throw Error('请先解决会话保存冲突。')
    }
    const response = await api(action === 'start' ? 'flow-start' : 'flow-control', {
      ...params,
      roomId,
      action,
      since: positions(),
    })
    receive(response)
  }
  useEffect(() => {
    let active = true,
      handle
    async function poll() {
      if (!active) return
      if (data.current)
        try {
          const result = await api('flow-state', { since: positions() })
          if (active) receive(result)
        } catch {}
      if (active) handle = setTimeout(poll, data.current?.rooms.some((r) => automatic(r.flow)) ? 1000 : 5500)
    }
    handle = setTimeout(poll, 1200)
    return () => {
      active = false
      clearTimeout(handle)
    }
  }, [])
  function loaded(ui) {
    archived.current = new Set(ui.rooms.filter((r) => r.origin).map((r) => r.id))
    return recover(ui)
  }
  function notify(text) {
    info(text)
    clearTimeout(notifyTimer.current)
    notifyTimer.current = setTimeout(() => info(''), 3900)
  }
  function persist() {
    clearTimeout(timer.current)
    const ui = data.current
    queue.current = queue.current
      .then(async () => {
        const outgoing = {
          ...ui,
          rooms: ui.rooms.map((r) =>
            archived.current.has(r.id) ? { ...r, messages: r.messages.filter((m) => !m.imported) } : r,
          ),
        }
        const state = await api('save', { ui: outgoing, revision: rev.current })
        rev.current = state.revision
        archived.current = new Set(ui.rooms.filter((r) => r.origin).map((r) => r.id))
        return true
      })
      .catch((e) => {
        fail(e.message)
        return false
      })
    return queue.current
  }
  function change(fn, later = false) {
    data.current = bind(fn(data.current))
    render(data.current)
    if (!later) return persist()
    else {
      clearTimeout(timer.current)
      timer.current = setTimeout(persist, 700)
    }
  }
  function edit(id, fn, later) {
    change((ui) => ({ ...ui, rooms: ui.rooms.map((r) => (r.id === id ? fn(r) : r)) }), later)
  }
  async function importBatch(batch) {
    const before = data.current.active
    const successful = await change((st) => ({ ...st, rooms: [...batch, ...st.rooms], active: batch[0].id }))
    if (!successful) {
      const ids = new Set(batch.map((r) => r.id))
      data.current = {
        ...data.current,
        active: before,
        rooms: data.current.rooms.filter((r) => !ids.has(r.id)),
      }
      render(data.current)
      throw Error('未保存导入内容。请检查磁盘空间或分批导入。')
    }
  }
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const { ui, revision, ...settings } = await api('start')
        if (!alive) return
        data.current = loaded(ui)
        rev.current = revision
        render(data.current)
        update(settings)
        if (settings.cli.codex.checking) update(await api('probe'))
      } catch (e) {
        fail(e.message)
      }
    }
    load()
    const refocus = () => {
      if (data.current)
        api('status')
          .then(update)
          .catch(() => {})
    }
    window.addEventListener('focus', refocus)
    const interval = setInterval(async () => {
      try {
        const { revision } = await api('ping')
        if (revision > rev.current && !jobs.current.size) {
          await queue.current
          if (revision > rev.current && !jobs.current.size) {
            const snap = await api('start')
            rev.current = snap.revision
            render((data.current = loaded(snap.ui)))
          }
        }
      } catch {
        fail('本机服务未响应。请重新启动合筌，然后刷新。')
      }
    }, 30000)
    return () => {
      alive = false
      clearInterval(interval)
      window.removeEventListener('focus', refocus)
    }
  }, [])
  useEffect(() => {
    if (!s?.chat.pending) return
    const handle = setInterval(async () => {
      try {
        const next = await api('status')
        update(next)
      } catch {}
    }, 1700)
    return () => clearInterval(handle)
  }, [s?.chat.pending])
  useEffect(() => {
    if (!s?.relay?.url && !s?.relay?.starting) return
    const tick = setInterval(
      () =>
        api('status')
          .then(update)
          .catch(() => {}),
      5000,
    )
    return () => clearInterval(tick)
  }, [s?.relay?.url, s?.relay?.starting])
  async function generate(room, user, targets, prior, retry = false) {
    const id = room.id
    if (jobs.current.has(id)) return
    const ctrl = new AbortController()
    const memory = memoryFor(data.current, room, user.text)
    const pending = targets.map((who, i) => ({
      id: unique(),
      who,
      provider: provider(who),
      alias: people[who].name,
      time: Date.now(),
      text: '',
      parent: user.id,
      status: (user.mode === 'relay' ? i > 0 : i >= 6) ? 'pending' : 'running',
      stage: user.mode !== 'relay' && i >= 6 ? '等待空闲位置' : undefined,
    }))
    const job = { ctrl, pending }
    jobs.current.set(id, job)
    edit(id, (r) => ({
      ...r,
      time: Date.now(),
      messages: [...r.messages, ...(retry ? [] : [user]), ...pending],
    }))
    const previous = []
    async function one(item) {
      const patch = (fields, later = false) =>
        edit(
          id,
          (r) => ({ ...r, messages: r.messages.map((m) => (m.id === item.id ? { ...m, ...fields } : m)) }),
          later,
        )
      if (ctrl.signal.aborted) {
        patch({ status: 'stopped' })
        return
      }
      const localOptIn = room.origin?.source === 'gemini' && room.dm && room.allowHistory === true
      const activeMemory = item.provider === 'gemini' && !s.cfg.appContext && !localOptIn ? '' : memory.text
      patch(
        { status: 'running', stage: '正在连接', memoryCount: activeMemory ? memory.included.length : 0 },
        true,
      )
      let text = ''
      try {
        const result = await stream(
          {
            job: item.id,
            id: item.provider,
            who: item.who,
            alias: item.alias,
            role: people[item.who].role,
            prompt: user.text,
            history: roleHistory(room, item.who, prior, previous),
            file: user.file,
            write: user.write,
            project: s.cfg.workspace,
            memory: activeMemory,
            relay: previous.length > 0,
            relayCount: previous.length,
            allowImportedContext: localOptIn,
          },
          ctrl.signal,
          (e) => {
            if ('delta' in e) {
              text += e.delta
              patch({ text, progress: '', stage: '正在回复' }, true)
            } else if (e.text) {
              text = e.text
              patch({ text, progress: '' }, true)
            } else patch(e, true)
          },
        )
        const finished = {
          status: 'done',
          text: result.text,
          usage: result.usage,
          progress: '',
          time: Date.now(),
          ...(result.model ? { model: result.model } : {}),
        }
        if (user.mode === 'relay') previous.push({ ...item, ...finished })
        patch(finished)
      } catch (e) {
        patch(ctrl.signal.aborted ? { status: 'stopped' } : { status: 'error', error: e.message })
      }
    }
    try {
      if (user.mode === 'relay') {
        for (const item of pending) await one(item)
      } else {
        let index = 0
        async function worker() {
          while (index < pending.length) await one(pending[index++])
        }
        await Promise.all(Array.from({ length: Math.min(pending.length, 6) }, worker))
      }
    } finally {
      jobs.current.delete(id)
    }
  }
  function send(room, p) {
    return generate(
      room,
      { ...p, id: unique(), who: 'me', time: Date.now() },
      p.targets,
      roleFeed(data.current, room),
    )
  }
  function retry(room, m) {
    if (jobs.current.has(room.id)) return notify('请等待本轮结束。')
    const messages = roleFeed(data.current, room)
    const index = messages.findIndex((x) => x.id === m.parent)
    if (index < 0) return
    const user = { ...messages[index], write: false }
    const prior = messages.slice(0, index)
    if (user.mode === 'relay')
      prior.push(
        ...messages
          .slice(index + 1, messages.indexOf(m))
          .filter((x) => x.parent === user.id && x.status === 'done' && x.who !== m.who),
      )
    if (messages[index].write) notify('重试使用只读权限。如需编辑，请重新发送。')
    generate(room, user, [m.who], prior, true)
  }
  function stop(id) {
    const job = jobs.current.get(id)
    if (!job) return
    job.ctrl.abort()
    for (const item of job.pending) api('stop', { job: item.id }).catch(() => {})
  }
  return {
    ui,
    s,
    update,
    failure,
    toast,
    notify,
    change,
    edit,
    send,
    retry,
    stop,
    persist,
    importBatch,
    collaborate,
  }
}
