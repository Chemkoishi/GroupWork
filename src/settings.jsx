import { useState, useEffect } from 'react'
import {
  ArrowUpRight,
  RefreshCw,
  Check,
  FolderOpen,
  ShieldCheck,
  Power,
  KeyRound,
  ExternalLink,
  LogOut,
  LoaderCircle,
  Monitor,
  AlertCircle,
} from 'lucide-react'
import { ids, names, people } from '../shared.mjs'
import { Logo, Anchor, Modal } from './views.jsx'
import { RelayPanel } from './relay.jsx'
import { api, ready, status, useURL } from './client.js'

export function Settings({ initial, s, update, close, notify, quit }) {
  const [id, select] = useState(initial),
    [loading, wait] = useState(''),
    [err, error] = useState(''),
    [key, setKey] = useState('')
  const { cfg, chat } = s
  const [draft, edit] = useState(cfg)
  const plan = draft.chatMode === 'plan'
  const change = (o) => edit((d) => ({ ...d, ...o }))
  useEffect(() => {
    if (chat.plan && !chat.models.length) execute('models')
  }, [chat.plan])
  useEffect(() => {
    if (chat.plan && s.cfg.chatMode === 'plan') change({ chatMode: 'plan', planModel: s.cfg.planModel })
  }, [chat.plan])
  async function execute(action, data = {}, end = false) {
    wait(action)
    error('')
    try {
      if (action === 'relay-open') update({ ...s, relay: { ...s.relay, starting: true, problem: '' } })
      const result = await api(action, data)
      update(result)
      if (action === 'folder' || data.resetDir) change({ workspace: result.cfg.workspace })
      if (data.forgetKey) setKey('')
      if (end) {
        notify('设置已保存')
        close()
      }
    } catch (e) {
      error(e.message)
      if (action === 'relay-open')
        api('status')
          .then(update)
          .catch(() => {})
    } finally {
      wait('')
    }
  }
  const busy = !!loading
  const role = () => (
    <label className="fieldname">
      角色说明
      <textarea
        className="field"
        rows="3"
        maxLength={1500}
        value={draft.roles[id] ?? people[id].role}
        onChange={(e) => change({ roles: { ...draft.roles, [id]: e.target.value } })}
      />
    </label>
  )
  function picker(title, options, k, defaultName) {
    return (
      <label className="fieldname">
        {title}
        <select className="field" value={draft[k]} onChange={(e) => change({ [k]: e.target.value })}>
          <option value="">{defaultName || '自动选择'}</option>
          {draft[k] && !options.some((m) => m.id === draft[k]) && (
            <option value={draft[k]}>{draft[k]}</option>
          )}
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const inCli = id === 'codex' || id === 'agy'
  return (
    <Modal title="连接设置" close={close} cls="settings">
      <div className="tabs">
        {[...ids, 'local'].map((k) => (
          <button
            className={k === id ? 'chosen' : ''}
            key={k}
            onClick={() => {
              select(k)
              error('')
            }}
          >
            {k === 'local' ? <Monitor size={17} /> : <Logo id={k} size={k === 'codex' ? 23 : 18} />}
            {names[k] || '本机'}
          </button>
        ))}
      </div>
      <div className="settings-main">
        {id === 'gemini' && (
          <>
            <RelayPanel {...{ s, execute, busy, change, draft }} />
            {role()}
          </>
        )}
        {id === 'chat' && (
          <>
            <div className="seg">
              <button className={plan ? 'on' : ''} onClick={() => change({ chatMode: 'plan' })}>
                ChatGPT 套餐
              </button>
              <button className={!plan ? 'on' : ''} onClick={() => change({ chatMode: 'api' })}>
                OpenAI API
              </button>
            </div>
            {plan ? (
              <>
                <p>
                  使用 Pro 等符合条件的 ChatGPT 套餐，不需要 API Key。首次登录时，请在 OpenAI
                  页面允许合筌使用套餐额度。
                </p>
                {!chat.plan ? (
                  <div className="line login">
                    {chat.pending ? (
                      <>
                        <LoaderCircle size={17} className="spin" /> 等待浏览器授权
                        <button className="link" onClick={() => execute('cancel-login')}>
                          取消
                        </button>
                      </>
                    ) : (
                      <>
                        <button className="sign" disabled={busy} onClick={() => execute('login', { id })}>
                          <Logo id="chat" size={20} />
                          使用 ChatGPT 登录
                        </button>
                        <button
                          className="link"
                          disabled={busy}
                          onClick={() => execute('login', { id, fresh: true })}
                        >
                          使用其他账号
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="line ok">
                      <Check size={17} />
                      <span className="truncate">{chat.email}</span>
                      <button className="link" onClick={() => execute('logout')} disabled={busy}>
                        退出登录
                      </button>
                    </div>
                    {picker(
                      '聊天模型',
                      chat.models,
                      'planModel',
                      chat.models[0] ? '自动 · ' + chat.models[0].name : '使用账号提供的首个可用模型',
                    )}
                    <button className="link" onClick={() => execute('models')} disabled={busy}>
                      刷新可用模型
                    </button>
                  </>
                )}
                {chat.message && <p className="warning">{chat.message}</p>}
                <div className="line under">
                  <Anchor url={useURL}>管理套餐用量</Anchor>
                  <Anchor url="https://chatgpt.com/">打开 ChatGPT 网页</Anchor>
                </div>
              </>
            ) : (
              <>
                <p>
                  仅在选用 API 模式时扣除 API 账户余额，费用与 ChatGPT
                  会员分开计算。程序不会自动在两种方式间切换。
                </p>
                <label className="fieldname">
                  OpenAI API Key
                  <input
                    className="field"
                    value={key}
                    autoComplete="off"
                    type="password"
                    onChange={(e) => setKey(e.target.value)}
                    placeholder={chat.apiKey ? '已配置，留空保持不变' : 'sk-… 或使用 OPENAI_API_KEY 环境变量'}
                  />
                </label>
                <div className="line">
                  <Anchor url="https://platform.openai.com/api-keys">管理 API 密钥</Anchor>
                  {chat.apiKey && (
                    <button onClick={() => execute('config', { forgetKey: true })}>移除本机保存的密钥</button>
                  )}
                </div>
                <label className="fieldname">
                  聊天模型
                  <input
                    className="field"
                    value={draft.apiModel}
                    onChange={(e) => change({ apiModel: e.target.value })}
                    placeholder="chat-latest"
                  />
                </label>
              </>
            )}
            {role()}
          </>
        )}
        {inCli && (
          <>
            <div className="line cli-line">
              {id === 'agy' ? <Logo id="antigravity" size={24} /> : <Logo id={id} size={28} />}
              <b>{id === 'agy' ? 'Antigravity CLI · agy' : 'Codex CLI'}</b>
              <span className="subtle">{s.cli[id].version}</span>
              <span className={'badge ' + (ready(s, id) ? 'online' : '')}>{status(s, id)}</span>
            </div>
            <p>
              {id === 'agy'
                ? '使用 Google 账号运行本机 agy。默认按模型列表选择 Gemini，也可在下方指定。当前使用规划模式。'
                : '沿用本机 Codex 的独立登录。默认使用只读沙箱。选定项目后，可以在输入框中单独授权 Codex 编辑本轮。'}
            </p>
            <div className="line">
              {!s.cli[id].installed ? (
                <Anchor
                  url={
                    id === 'agy'
                      ? 'https://antigravity.google/download'
                      : 'https://developers.openai.com/codex/cli/'
                  }
                >
                  查看安装方式
                </Anchor>
              ) : (
                !ready(s, id) && (
                  <button className="primary" disabled={busy} onClick={() => execute('login', { id })}>
                    打开登录终端
                  </button>
                )
              )}
              <button className="secondary" disabled={busy} onClick={() => execute('probe')}>
                <RefreshCw size={15} />
                重新检测
              </button>
            </div>
            {id === 'agy' ? (
              picker(
                'Gemini 模型',
                s.models,
                'agyModel',
                s.models[0] ? '自动 · ' + s.models[0].name : '自动读取 agy models',
              )
            ) : (
              <label className="fieldname">
                Codex 模型
                <input
                  className="field"
                  value={draft.codexModel}
                  onChange={(e) => change({ codexModel: e.target.value })}
                  placeholder="留空使用 CLI 默认模型"
                />
              </label>
            )}
            {role()}
          </>
        )}
        {id === 'local' && (
          <>
            <div className="machine">
              <div className="line">
                <h3>本机环境</h3>
                <button disabled={busy} className="link" onClick={() => execute('probe')}>
                  <RefreshCw size={14} />
                  重新检测
                </button>
              </div>
              <p>
                {s.diagnostics.app} · {s.diagnostics.arch}　Node.js {s.diagnostics.node}　端口{' '}
                {s.diagnostics.port}
              </p>
              <small>应用数据目录</small>
              <code>{s.diagnostics.data}</code>
              {s.diagnostics.tools.map((t) => (
                <div key={t.id} className="tool-row">
                  <div>
                    <b>{t.id}</b>
                    <small>
                      {t.stale
                        ? '原路径失效，已重新查找'
                        : t.chosen
                          ? '手动指定'
                          : t.path
                            ? '自动识别'
                            : '未找到'}
                    </small>
                    {t.chosen && (
                      <button onClick={() => execute('tool-path', { id: t.id, reset: true })} disabled={busy}>
                        恢复自动
                      </button>
                    )}
                    {s.windows && (
                      <button onClick={() => execute('tool-path', { id: t.id })} disabled={busy}>
                        选择程序
                      </button>
                    )}
                  </div>
                  {t.path && <code>{t.path}</code>}
                </div>
              ))}
            </div>
            <h3>项目目录</h3>
            {s.diagnostics.workspaceMissing && (
              <p className="warning">原项目路径已失效。当前使用空白目录，请重新选择项目后再编辑。</p>
            )}
            <p>
              Codex 和 Antigravity 在此目录启动。请只选择可信项目。Gemini 网页与手机、ChatGPT
              只接收文本，不直接读取项目。
            </p>
            <div className="path">{cfg.workspace || '未指定 · 使用合筌的空白工作目录'}</div>
            <div className="line">
              <button className="secondary" onClick={() => execute('folder')} disabled={busy}>
                <FolderOpen size={16} />
                选择目录
              </button>
              {cfg.workspace && (
                <button className="link" onClick={() => execute('config', { resetDir: true })}>
                  取消关联
                </button>
              )}
            </div>
            <h3>数据与隐私</h3>
            <p>
              会话及记忆以明文保存在本机应用数据目录。升级会沿用原目录。Windows 登录令牌和密钥使用当前用户的
              DPAPI 加密。模型服务及命令行工具可能另行保留记录。
            </p>
            <p>群聊会将近期消息和附件发给所选成员。不同群聊和私聊各有独立上下文，请避免发送密码或密钥。</p>
            <button className="secondary" onClick={quit}>
              <Power size={15} />
              退出合筌服务
            </button>
          </>
        )}
        {err && (
          <div className="error">
            <AlertCircle size={17} />
            {err}
          </div>
        )}
      </div>
      <div className="actions">
        <small>
          {busy ? '正在处理…' : '合筌 · GROUP WORK 0.9.0 · ' + (s.relay.url ? '临时通道已开' : '仅本机访问')}
        </small>
        <button className="secondary" onClick={close}>
          关闭
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => execute('config', { ...draft, apiKey: plan ? '' : key }, true)}
        >
          保存设置
        </button>
      </div>
    </Modal>
  )
}
