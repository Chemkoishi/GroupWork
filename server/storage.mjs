import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'

export const windows = process.platform === 'win32'
// Preserve existing installations in place. New installs use GroupWork.
const root = process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share')
const fresh = path.join(root, 'GroupWork')
export const legacyDir = path.join(root, 'Tongxi')
export const option = (name) => process.env['GROUPWORK_' + name] || process.env['TONGXI_' + name]
const installed = (dir) =>
  ['chats.json', 'config.json', 'credentials.bin', 'usage.json'].some((f) => fs.existsSync(path.join(dir, f)))
export const data = option('DATA') || (!installed(fresh) && installed(legacyDir) ? legacyDir : fresh)
export const emptyRoot = path.join(data, 'workspace')
export const psExe = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
)
export function ensureData() {
  fs.mkdirSync(emptyRoot, { recursive: true, mode: 0o700 })
}
export function atomic(file, bytes) {
  const dest = path.join(data, file),
    tmp = dest + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(tmp, dest)
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
  }
}
export function read(file, fallback) {
  const p = path.join(data, file)
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback
}
// The pass-through on Unix is only used for files created with mode 0600 in a private directory.
function protect(bytes, operation) {
  if (!windows) return bytes
  const cmd =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $o=[System.Security.Cryptography.ProtectedData]::" +
    operation +
    '($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($o))'
  const r = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-Command', cmd], {
    input: bytes.toString('base64'),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 12000,
  })
  if (r.status !== 0 || !r.stdout.trim())
    throw Error('Windows 无法保护或读取此账号的凭据。请使用原 Windows 用户启动。')
  return Buffer.from(r.stdout.trim(), 'base64')
}
export function loadVault() {
  const f = path.join(data, 'credentials.bin')
  return fs.existsSync(f) ? JSON.parse(protect(fs.readFileSync(f), 'Unprotect').toString('utf8')) : {}
}
export function saveVault(obj) {
  atomic('credentials.bin', protect(Buffer.from(JSON.stringify(obj)), 'Protect'))
}
export function cleanError(e) {
  return String(e?.message || e || '连接中断')
    .replace(/(bearer\s+|sk-|eyJ[a-zA-Z0-9_-]{8})[a-zA-Z0-9_./+=-]+/gi, '[已隐藏]')
    .replace(/https?:\/\/[^\s]+[?][^\s]*/gi, '[链接]')
    .slice(0, 390)
}
