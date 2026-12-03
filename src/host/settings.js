// 插件设置：配音、配乐用什么（离线模型或用户自己的 key），导出位置，同时渲染几段，lovideo 账号。
// 整个文件只存在本机（权限 0600），key 不进作品数据、不上传 lovideo。导演帮用户配置时 key 会经过对话，界面和工具结果里只显示末 4 位。
import { EventEmitter } from 'node:events'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { dataDir, defaultExportDir, ensureDir } from './paths.js'
import { readJson, updateJson, writeJson } from './json-file.js'

export const VOICE_PROVIDERS = ['local', 'system', 'doubao', 'elevenlabs', 'openai', 'none']
// 要不要配乐由每部片子的开关定，这里只选用什么来做（没有「不配乐」）
export const MUSIC_PROVIDERS = ['local', 'volcengine', 'elevenlabs']
/**
 * 各家服务的 key，按服务分开存：换配音服务不会冲掉另一家的 key；
 * ElevenLabs 配音和配乐用同一把，火山配乐要 AccessKey + SecretKey 两把。
 */
export const KEY_NAMES = ['doubao', 'elevenlabs', 'openai', 'volcAk', 'volcSk']

/** 最多同时渲染几段：默认 4，最多 10（每段一个浏览器页面，再多普通电脑吃不消） */
export const MAX_PARALLEL = 10

const DEFAULTS = {
  version: 1,
  // 默认用离线配音：首次制作前先安装最小的默认离线配音模型（Kokoro 82M），后续随时可在设置里切换其他模型或云端服务
  // voices：每家服务选的声音 { doubao: 'seed-tts-2.0/zh_female_vv_uranus_bigtts', elevenlabs: 'voice_id', openai: 'alloy' }
  // openaiUrl / openaiModel：只有「OpenAI 兼容」要自己填
  voice: { provider: 'local', voices: {}, openaiUrl: '', openaiModel: '' },
  // 配乐：默认用离线配乐（没下载模型时这部片子先不配，卡片上提示去下载）
  music: { provider: 'local' },
  keys: Object.fromEntries(KEY_NAMES.map(k => [k, ''])),
  exportDir: '',
  parallel: 4,
  model: null,
  site: 'https://lovideo.ai',
  account: null,
  // 离线模型：装好并测过速的模型 { id: { rtf, load, backend, at } }；active 是配音用的，musicActive 是配乐用的
  local: { models: {} },
}

const file = () => join(ensureDir(dataDir()), 'settings.json')

export function readSettings() {
  return withDefaults(readJson(file(), {}))
}

function withDefaults(saved) {
  saved = saved || {}
  return {
    ...DEFAULTS,
    ...saved,
    voice: { ...DEFAULTS.voice, ...(saved.voice || {}), voices: { ...(saved.voice?.voices || {}) } },
    // 以前存过的「不配乐」按离线配乐算
    music: { ...DEFAULTS.music, ...(saved.music || {}), ...(MUSIC_PROVIDERS.includes(saved.music?.provider) ? {} : { provider: DEFAULTS.music.provider }) },
    keys: { ...DEFAULTS.keys, ...(saved.keys || {}) },
    local: { models: {}, ...(saved.local || {}) },
  }
}

export function writeSettings(next) {
  writeJson(file(), next, { secret: true })
  return next
}

/**
 * 改设置：在锁里读最新的设置交给 fn 改（同步），再写回，返回改后的设置。
 * DSH 桌面版和网页版可能同时改，各改各的项不会互相冲掉。
 */
/** 设置改了就发 'change'：分镜卡上的配音、配乐跟着刷新（比如去设置换了服务、填了 Key 再回来） */
export const settingsEvents = new EventEmitter()

export function changeSettings(fn) {
  const r = updateJson(file(), saved => {
    const s = withDefaults(saved)
    fn(s)
    return s
  }, { secret: true })
  settingsEvents.emit('change')
  return r
}

const mask = key => (key ? `••••${String(key).slice(-4)}` : '')

/** 某家服务配音时实际用的参数（配音模块只认这个形状） */
export function voiceConfig(s = readSettings()) {
  const p = s.voice.provider
  return {
    provider: p,
    key: { doubao: s.keys.doubao, elevenlabs: s.keys.elevenlabs, openai: s.keys.openai }[p] || '',
    voice: s.voice.voices?.[p] || '',
    url: p === 'openai' ? s.voice.openaiUrl : '',
    model: p === 'openai' ? s.voice.openaiModel : '',
  }
}

/** 给界面看的设置：key 只露末 4 位 */
export function publicSettings(s = readSettings()) {
  return {
    voice: { provider: s.voice.provider, voices: s.voice.voices, openaiUrl: s.voice.openaiUrl, openaiModel: s.voice.openaiModel },
    music: { provider: s.music.provider },
    // { doubao: '••••1a2b' 或 '' }：有没有填、末 4 位
    keys: Object.fromEntries(KEY_NAMES.map(k => [k, mask(s.keys[k])])),
    exportDir: s.exportDir || defaultExportDir(),
    parallel: s.parallel,
    model: s.model,
    site: s.site,
    account: s.account ? { email: s.account.email, name: s.account.name, at: s.account.at } : null,
  }
}

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined)

/** 判断 IP（IPv4 / IPv6 / IPv4-mapped IPv6）是否属于本机、内网、链路本地或元数据保留段 */
export function isPrivateIp(raw) {
  let ip = String(raw || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]
  if (!ip) return true
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7)
    if (isIP(tail) === 4) ip = tail
    else {
      // ::ffff:7f00:1 等十六进制形式的 IPv4 映射地址
      const parts = tail.split(':')
      if (parts.length === 2 && parts.every(p => /^[0-9a-f]{1,4}$/.test(p))) {
        const hi = parseInt(parts[0], 16)
        const lo = parseInt(parts[1], 16)
        ip = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`
      }
    }
  }
  const ver = isIP(ip)
  if (ver === 4) {
    const [a, b] = ip.split('.').map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    )
  }
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true
    const head = ip.split(':')[0]
    if (/^f[cd][0-9a-f]{2}$/.test(head)) return true // fc00::/7 唯一本地地址
    if (/^fe[89ab][0-9a-f]$/.test(head)) return true // fe80::/10 链路本地
    if (/^ff[0-9a-f]{2}$/.test(head)) return true // ff00::/8 组播
    return false
  }
  return true
}

/**
 * 校验 OpenAI 兼容配音接口地址：
 * 只允许公网 https:// 地址，不允许内嵌账密，禁止指向 localhost / 内网 / 链路本地 / 云元数据地址。
 * 空字符串表示使用官方默认 https://api.openai.com/v1。
 */
export function validateOpenaiUrl(raw) {
  const s = typeof raw === 'string' ? raw.trim().slice(0, 300) : ''
  if (!s) return ''
  let u
  try {
    u = new URL(s)
  } catch {
    throw Object.assign(new Error('OpenAI 兼容接口地址格式不对，请填完整的 https:// 网址'), { status: 400 })
  }
  if (u.protocol !== 'https:') throw Object.assign(new Error('OpenAI 兼容接口地址必须使用 https://'), { status: 400 })
  if (u.username || u.password) throw Object.assign(new Error('OpenAI 兼容接口地址不能包含用户名或密码'), { status: 400 })
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata'
  ) {
    throw Object.assign(new Error('OpenAI 兼容接口地址不能指向本机或内网地址'), { status: 400 })
  }
  if (isIP(host) && isPrivateIp(host)) {
    throw Object.assign(new Error('OpenAI 兼容接口地址不能指向本机、内网或保留 IP'), { status: 400 })
  }
  return s.replace(/\/+$/, '')
}

/**
 * 合并界面（或导演的 lovideo_configure）提交的修改：
 *   voice: { provider, voices: { doubao: '…' }, openaiUrl, openaiModel }
 *   music: { provider }
 *   keys:  { doubao: '…' }  空字符串或掩码表示不改，null 表示删除
 */
export function updateSettings(patch = {}) {
  return changeSettings(s => applyPatch(s, patch))
}

function applyPatch(s, patch) {
  const pickProvider = (cur, p, providers) => {
    if (p === undefined) return cur
    if (!providers.includes(p)) throw Object.assign(new Error('不支持的服务商'), { status: 400 })
    return p
  }
  let openaiUrlChanged = false
  if (patch.voice && typeof patch.voice === 'object') {
    const v = patch.voice
    s.voice.provider = pickProvider(s.voice.provider, v.provider, VOICE_PROVIDERS)
    if (v.voices && typeof v.voices === 'object') {
      for (const [p, id] of Object.entries(v.voices)) if (VOICE_PROVIDERS.includes(p)) s.voice.voices[p] = str(id, 200) ?? ''
    }
    if (v.openaiUrl !== undefined) {
      const nextUrl = validateOpenaiUrl(v.openaiUrl)
      if (nextUrl !== (s.voice.openaiUrl || '').replace(/\/+$/, '')) openaiUrlChanged = true
      s.voice.openaiUrl = nextUrl
    }
    if (v.openaiModel !== undefined) s.voice.openaiModel = str(v.openaiModel, 100) ?? ''
  }
  if (patch.music && typeof patch.music === 'object') s.music.provider = pickProvider(s.music.provider, patch.music.provider, MUSIC_PROVIDERS)
  let openaiKeyUpdated = false
  if (patch.keys && typeof patch.keys === 'object') {
    for (const k of KEY_NAMES) {
      const val = patch.keys[k]
      if (val === null) s.keys[k] = ''
      else if (typeof val === 'string' && val.trim() && !val.startsWith('••••')) {
        s.keys[k] = val.trim()
        if (k === 'openai') openaiKeyUpdated = true
      }
    }
  }
  // 切换 OpenAI 兼容接口地址时，如果这次没同时填入新 Key，清空旧 Key，防止已保存的密钥被发往新主机
  if (openaiUrlChanged && !openaiKeyUpdated) s.keys.openai = ''
  if (patch.exportDir !== undefined) s.exportDir = str(patch.exportDir, 1000) ?? ''
  if (patch.parallel !== undefined) {
    const n = Number(patch.parallel)
    if (!Number.isInteger(n) || n < 1 || n > MAX_PARALLEL) throw Object.assign(new Error(`最多同时渲染只能是 1 到 ${MAX_PARALLEL} 段`), { status: 400 })
    s.parallel = n
  }
  if (patch.model !== undefined) {
    const m = patch.model
    s.model = m && typeof m.provider === 'string' && typeof m.model === 'string' ? { provider: m.provider, model: m.model } : null
  }
}

export function setAccount(account) {
  return changeSettings(s => {
    s.account = account
  })
}
