import { findBin, query, streams, validWorkspace } from './local.mjs'
import { emptyRoot } from './storage.mjs'
import { existsSync } from 'node:fs'
export async function probe(id) {
  const bin = findBin(id)
  if (!bin) return { installed: false, ready: false, version: '' }
  let version = ''
  try {
    version = (await query(bin, ['--version'])).split(/\r?\n/)[0].replace(/^codex-cli /, '')
    await query(bin, id === 'agy' ? ['login', '--status'] : ['login', 'status'], 14000)
    return { installed: true, ready: true, version }
  } catch {
    return { installed: true, ready: false, version }
  }
}
export async function geminiModels() {
  const bin = findBin('agy')
  if (!bin) throw Error('未找到 agy。')
  const out = await query(bin, ['models'], 25000)
  const list = out
    .split(/\r?\n/)
    .filter((line) => /^gemini-(?!pro-orchestrator)\S+\s/i.test(line))
    .map((line) => ({ id: line.split(/\s/)[0], name: line.replace(/^\S+\s+/, '') }))
  if (!list.length) throw Error('未取得 Gemini 模型，请检查 agy 登录状态。')
  return list
}
export async function runCLI(id, cfg, task, signal, send) {
  const bin = findBin(id)
  if (!bin) throw Error(id === 'agy' ? '请先安装 Google Antigravity CLI（agy）。' : '请先安装 Codex CLI。')
  const cwd = cfg.workspace || emptyRoot
  if (!validWorkspace(cwd)) throw Error('项目目录不可用，请重新选择。')
  const prompt = task.instructions + '\n\n' + task.input
  let result = '',
    usage,
    tokens,
    done = false
  if (id === 'codex') {
    const args = [
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--json',
      '--sandbox',
      task.write ? 'workspace-write' : 'read-only',
      '--ignore-user-config',
      '--no-subagents',
    ]
    if (cfg.codexModel) args.push('--model', cfg.codexModel)
    args.push('-')
    send({ stage: task.write ? '正在处理项目' : '正在分析', model: cfg.codexModel || 'Codex CLI' })
    let lastError = ''
    await streams(bin, args, cwd, prompt, signal, (ev) => {
      if (ev.type === 'error') lastError = ev.message
      if (ev.type === 'turn.failed') throw Error(ev.error?.message || lastError || 'Codex 请求失败。')
      if (ev.type === 'item.started' && ev.item?.type === 'command_execution') send({ stage: '检查项目中' })
      if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') {
        if (ev.item.phase === 'commentary') send({ stage: '正在处理', progress: ev.item.text.slice(0, 220) })
        else {
          result = ev.item.text
          send({ text: result })
        }
      }
      if (ev.type === 'turn.completed') {
        done = true
        if (ev.usage) {
          usage = (ev.usage.input_tokens || 0) + (ev.usage.output_tokens || 0)
          tokens = {
            input: ev.usage.input_tokens,
            output: ev.usage.output_tokens,
            cached: ev.usage.cached_input_tokens,
          }
        }
      }
    })
    if (!done && lastError) throw Error(lastError)
  } else {
    const model = cfg.agyModel || (await geminiModels())[0].id
    if (!/^gemini-[\w.-]+$/i.test(model)) throw Error('请选择有效的 Gemini 模型。')
    send({ stage: '正在分析', model })
    const args = [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--mode',
      'plan',
      '--sandbox',
      '--model',
      model,
      '--print-timeout',
      '10m',
    ]
    await streams(
      bin,
      args,
      cwd,
      JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n',
      signal,
      (ev) => {
        const step = ev.step_update
        if (step?.step_type === 'agent_response' && step.text_delta) send({ delta: step.text_delta })
        if (step?.step_type === 'tool') send({ stage: '检查项目中' })
        if (ev.event === 'error') throw Error(ev.error?.message || ev.error || 'Antigravity 连接失败。')
        if (ev.event === 'result') {
          const r = ev.result
          if (r.status !== 'SUCCESS')
            throw Error(r.error?.message || r.error || r.response || 'Antigravity 未完成请求。')
          done = true
          result = r.response
          usage = r.usage?.total_tokens
          if (r.usage)
            tokens = {
              input: r.usage.input_tokens,
              output: r.usage.output_tokens,
              cached: r.usage.cache_read_tokens,
            }
        }
      },
    )
  }
  if (!done || !result?.trim()) throw Error('未收到完整的文字回复。请检查连接设置。')
  return { text: result.trim(), usage, tokens }
}
