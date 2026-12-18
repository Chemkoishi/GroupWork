import { useState, useRef } from 'react'
import {
  Boxes,
  Download,
  FileUp,
  Plus,
  Check,
  ArrowLeft,
  Edit3,
  KeyRound,
  Monitor,
  ArrowUpRight,
  ShieldCheck,
  LoaderCircle,
  Trash2,
  ChevronRight,
} from 'lucide-react'
import { Modal, Btn } from './views.jsx'
import { api, status } from './client.js'
import { protocols, normalizeProfile, localURL } from '../models.mjs'
import { parseProfiles, exportProfiles } from './model-config.mjs'
const empty = () => ({
  name: '',
  model: '',
  protocol: 'openai',
  base: protocols.openai.base,
  apiKey: '',
  enabled: true,
  stream: true,
})
const template = [
  { ...empty(), name: '本地模型', model: 'qwen3:8b', base: 'http://127.0.0.1:11434/v1' },
  { ...empty(), name: '日常对话', model: 'chat-latest', protocol: 'responses' },
]
function download(items, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([exportProfiles(items)], { type: 'application/json' }))
  a.download = filename + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2500)
}
export function ModelManager({ s, close, apply, selected, openChat, showLocal }) {
  const existing = s.profiles.find((x) => x.id === selected)
  const [form, set] = useState(existing ? { ...existing, apiKey: '' } : null)
  const [batch, rows] = useState([]),
    [err, error] = useState(''),
    [busy, wait] = useState(false),
    [index, editIndex] = useState(null)
  const files = useRef()
  const change = (patch) => {
    set((f) => ({ ...f, ...patch }))
    error('')
  }
  function back() {
    set(null)
    editIndex(null)
    error('')
  }
  const start = (p, i = null) => {
    set({ ...empty(), ...p })
    editIndex(i)
    error('')
  }
  const review = (items) => {
    back()
    rows(items.map((x) => ({ ...x, chosen: true })))
  }
  async function read(file) {
    if (!file) return
    try {
      if (file.size > 1000000) throw Error('文件超过 1 MB。')
      review(parseProfiles(await file.text(), file.name))
    } catch (e) {
      error(e.message)
    }
  }
  async function discover(port) {
    wait(true)
    try {
      const list = await api('local-models', { port })
      if (!list.items.length) throw Error('没有可用的模型，请先在本机服务中加载。')
      review(list.items)
    } catch (e) {
      error(e.message)
    } finally {
      wait(false)
    }
  }
  async function save(items) {
    wait(true)
    error('')
    try {
      items.forEach(normalizeProfile)
      if (index !== null) {
        rows((old) => old.map((x, i) => (i === index ? { ...form, chosen: true } : x)))
        back()
        return
      }
      const next = await api('profiles', { items })
      await apply(next, items.length)
    } catch (e) {
      error(e.message)
    } finally {
      wait(false)
    }
  }
  const chosen = batch.filter((x) => x.chosen)
  return (
    <Modal title="模型与 API" close={close} cls="model-manager">
      {form ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save([form])
          }}
        >
          <button type="button" className="text-act" onClick={back}>
            <ArrowLeft size={15} />
            返回{index !== null ? '预览' : '模型列表'}
          </button>
          <div className="form-two">
            <label className="fieldname">
              显示名
              <input
                autoFocus
                required
                maxLength={32}
                className="field"
                placeholder="如 本地评审"
                value={form.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label className="fieldname">
              模型 ID
              <input
                className="field"
                required
                placeholder="服务商提供的模型 ID"
                value={form.model}
                onChange={(e) => change({ model: e.target.value })}
              />
            </label>
          </div>
          <label className="fieldname">
            接口协议
            <select
              className="field"
              value={form.protocol}
              onChange={(e) => {
                const protocol = e.target.value
                change({ protocol, base: protocols[protocol].base, useEnv: false, apiKey: '' })
              }}
            >
              {Object.entries(protocols).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label className="fieldname">
            基础地址
            <input
              className="field"
              type="url"
              required
              value={form.base}
              onChange={(e) => change({ base: e.target.value, useEnv: false })}
            />
          </label>
          <label className="fieldname">
            API Key
            <input
              className="field"
              type="password"
              autoComplete="new-password"
              disabled={form.useEnv || form.clearKey}
              placeholder={form.hasKey ? '留空保留已保存密钥' : '本机无鉴权服务可留空'}
              value={form.apiKey || ''}
              onChange={(e) => change({ apiKey: e.target.value })}
            />
          </label>
          {form.base === protocols[form.protocol].base && (
            <label className="tick">
              <input
                type="checkbox"
                checked={!!form.useEnv}
                onChange={(e) => change({ useEnv: e.target.checked, apiKey: '', clearKey: false })}
              />
              使用本机环境变量 {protocols[form.protocol].env}
            </label>
          )}
          {form.hasKey && (
            <label className="tick">
              <input
                type="checkbox"
                checked={!!form.clearKey}
                onChange={(e) => change({ clearKey: e.target.checked, apiKey: '', useEnv: false })}
              />
              清除已保存密钥
            </label>
          )}
          <div className="line">
            <label className="tick">
              <input
                type="checkbox"
                checked={form.enabled !== false}
                onChange={(e) => change({ enabled: e.target.checked })}
              />
              启用模型
            </label>
            <label className="tick">
              <input
                type="checkbox"
                checked={form.stream !== false}
                onChange={(e) => change({ stream: e.target.checked })}
              />
              流式输出
            </label>
          </div>
          <p className="fine">
            保存不会发送请求。仅将消息发往你信任的地址。变更协议或地址时，请重新输入密钥。
          </p>
          {err && <p className="model-error">{err}</p>}
          <div className="actions">
            <button type="button" className="secondary" onClick={back}>
              取消
            </button>
            <button className="primary" disabled={busy}>
              {index !== null ? '更新预览' : '保存模型'}
            </button>
          </div>
        </form>
      ) : batch.length ? (
        <section>
          <h3>确认要导入的模型</h3>
          <p>请核对每条地址和密钥来源。选中的模型会创建独立私聊，不会被自动加到已有群聊。</p>
          <div className="models-list">
            {batch.map((item, i) => (
              <div className="model-row" key={i}>
                <input
                  type="checkbox"
                  checked={!!item.chosen}
                  aria-label={'选择 ' + item.name}
                  onChange={() =>
                    rows((list) => list.map((x, j) => (j === i ? { ...x, chosen: !x.chosen } : x)))
                  }
                />
                <div>
                  <b>{item.name}</b>
                  <em>
                    {protocols[item.protocol]?.name} · {item.model}
                  </em>
                  <code>{item.base}</code>
                </div>
                <small>
                  {item.apiKey
                    ? '含密钥'
                    : item.useEnv
                      ? '环境变量'
                      : localURL(new URL(item.base))
                        ? '本机'
                        : '未填密钥'}
                </small>
                <Btn title={'编辑 ' + item.name} onClick={() => start(item, i)}>
                  <Edit3 />
                </Btn>
              </div>
            ))}
          </div>
          {err && <p className="model-error">{err}</p>}
          <div className="actions">
            <button className="secondary" onClick={() => review([])}>
              取消
            </button>
            <button className="primary" disabled={busy || !chosen.length} onClick={() => save(chosen)}>
              确认导入 {chosen.length} 个模型
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="api-actions">
            <button className="primary" onClick={() => start(empty())}>
              <Plus size={16} />
              新增模型
            </button>
            <button className="secondary" onClick={() => files.current.click()}>
              <FileUp size={16} />
              导入配置
            </button>
            <input
              ref={files}
              hidden
              type="file"
              onChange={(e) => {
                read(e.target.files[0])
                e.target.value = ''
              }}
            />
            <button className="text-act" onClick={() => download(template, 'groupwork.example')}>
              下载模板
            </button>
          </div>
          <p className="fine">
            支持 JSON、.env 和 Codex config.toml。文件在本机解析，已保存的密钥不会出现在导出文件里。
          </p>
          <div className="local-models">
            <Monitor size={17} />
            <b>读取本机模型</b>
            <button disabled={busy} onClick={() => discover(11434)}>
              Ollama
            </button>
            <button disabled={busy} onClick={() => discover(1234)}>
              LM Studio
            </button>
            {busy && <LoaderCircle className="spin" size={14} />}
          </div>
          {err && <p className="model-error">{err}</p>}
          <div className="models-list">
            {s.profiles.map((x) => (
              <div className="model-row" key={x.id}>
                <Boxes size={21} />
                <div>
                  <b>{x.name}</b>
                  <em>{x.model}</em>
                  <code>{x.base}</code>
                </div>
                <small>{status(s, x.id)}</small>
                <Btn title={'编辑 ' + x.name} onClick={() => start(x)}>
                  <Edit3 />
                </Btn>
                <Btn title={'打开 ' + x.name} onClick={() => openChat(x.id)}>
                  <ArrowUpRight />
                </Btn>
              </div>
            ))}
          </div>
          {!s.profiles.length && (
            <div className="mid-blank">
              <Boxes size={29} />
              <b>为合筌添加模型</b>
              <span>配置后可用作群聊成员、独立私聊或角色的底层模型。</span>
            </div>
          )}
          <div className="actions">
            <button className="text-act" onClick={showLocal}>
              本机环境检测
              <ChevronRight size={14} />
            </button>
            <button
              className="secondary"
              disabled={!s.profiles.length}
              onClick={() => download(s.profiles, 'groupwork.models')}
            >
              <Download size={15} />
              导出无密钥配置
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
