import { randomUUID } from 'node:crypto'
// 给导演（DSH 里的 agent）用的工具。每个工具在对话里都有一张 lovideo 自己画的卡片（见 src/client/cards），
// 卡片按工具结果里的作品 id 去读本机的同一份数据，所以对话卡片和管理页永远一致。
// 工具和界面按钮调的是同一组函数（docs/DSH-user-actions：一个操作，两个调用方）。
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { defaultAspect } from './composer.js'
import { DEFAULT_DURATION, FILM_DURATIONS, MIN_SHOT_SEC, createWork, listWorks, requireWork, updateWork, workDir } from './works.js'
import { estimateSeconds, voiceReady } from './localvoice.js'
import { listMine, listStyles, resolveStyle } from './styles.js'
import { SENTENCE_MAX, joinSentences, sentencesOf } from './narration.js'
import { styleSheets } from './stylesheets.js'
import { ASPECTS, pauseProduction, startProduction, narrationText } from './produce.js'
import { reviseFilm, setSwitches } from './edit.js'
import { openInJianying, startExport, waitExport } from './export.js'
import { saveDistilled, startDistill } from './distill.js'
import { runtimeStatus } from './runtime.js'
import { MUSIC_PROVIDERS, VOICE_PROVIDERS, readSettings, updateSettings, voiceConfig } from './settings.js'
import { speak } from './tts.js'
import { generateMusic } from './music.js'
import { voiceCatalog } from './voicecatalog.js'
import { ensureDir, tmpDir } from './paths.js'
import { MEDIA_PER_SCENE, importMedia, sceneMedia } from './media.js'
import { join } from 'node:path'
import { modelInfo } from './llm.js'

const text = s => [{ type: 'text', text: s }]

/** 「要先登录」的工具错误带这个记号：卡片据此在原地给登录按钮，而不是把给模型的话显示给用户 */
export const LOGIN_MARK = '【需要登录】'

/**
 * 导演自己就能改好的错（参数不对、分镜太长太短、镜头太多）带这个记号：
 * 只说给导演听，对话里不显示失败卡片，导演改好再调用一次就行
 */
export const FIX_MARK = '【请改好后再调用】'
const fixable = msg => Object.assign(new Error(`${FIX_MARK}${msg}`), { code: 'fixable' })

/* ---------- 登录后自动继续 ---------- */

// 因为没登录卡住的会话（会话 id → 导演）；网站确认登录后逐个通知它们接着做
const loginWaiters = new Map()
function waitLogin(exec) {
  const agent = exec?.agent
  if (agent && typeof agent.followup === 'function') loginWaiters.set(agent.id ?? randomUUID(), agent)
}

/** 登录成功：叫醒所有等着登录的导演，让它们自己把卡住的那一步重做一遍 */
export function notifyLogin(account, ctx) {
  for (const [sessionId, held] of loginWaiters) {
    let live
    try {
      live = ctx?.get('agents')?.get(sessionId)
    } catch {
      live = undefined
    }
    followup(live || held, `[lovideo 通知] 用户已经登录 lovideo${account?.email ? `（${account.email}）` : ''}，官方风格现在可以用了。请直接继续刚才因为没登录卡住的那一步（比如用同样的参数重新调用 lovideo_plan，或重新开拍），不要再问用户，也不用再调用 lovideo_setup。`)
  }
  loginWaiters.clear()
}

// 因为还没装离线配音卡住的会话（会话 id → 导演）；装好默认配音模型后通知它们接着做
const voiceWaiters = new Map()
function waitVoice(exec) {
  const agent = exec?.agent
  if (agent && typeof agent.followup === 'function') voiceWaiters.set(agent.id ?? randomUUID(), agent)
}

/** 离线配音模型装好：叫醒等着配音就绪的导演 */
export function notifyVoiceReady(model, ctx) {
  if (model?.kind !== 'voice') return
  for (const [sessionId, held] of voiceWaiters) {
    let live
    try {
      live = ctx?.get('agents')?.get(sessionId)
    } catch {
      live = undefined
    }
    followup(live || held, `[lovideo 通知] 用户已经安装好离线配音模型（${model.name || model.id}），现在可以继续视频制作流程（选风格、出分镜或开拍），不用再调用 lovideo_setup。`)
  }
  voiceWaiters.clear()
}

function followup(agent, msg) {
  try {
    // 和 DSH 的 createUserMessage 一样：要有 id 和 role，否则会话历史会坏
    agent.followup(Object.freeze({ id: randomUUID(), role: 'user', content: [{ type: 'text', text: msg }], source: { kind: 'dsh-lovideo' } }))
  } catch {
    // 会话已经关了
  }
}
const ANY = { type: 'object', additionalProperties: true }

/** 只做最基本的校验：必填、类型、枚举；复杂的约束在函数里报错 */
function check(args, schema, at = '') {
  const errs = []
  if (schema.type === 'object') {
    if (typeof args !== 'object' || args === null || Array.isArray(args)) return [`${at || '参数'}应该是对象`]
    for (const k of schema.required || []) if (args[k] === undefined || args[k] === '') errs.push(`缺少 ${at}${k}`)
    for (const [k, v] of Object.entries(args)) {
      const p = schema.properties?.[k]
      if (!p) {
        if (schema.additionalProperties === false) errs.push(`未知参数 ${at}${k}`)
        continue
      }
      errs.push(...check(v, p, `${at}${k}.`))
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(args)) return [`${at.slice(0, -1)} 应该是数组`]
    if (schema.minItems && args.length < schema.minItems) errs.push(`${at.slice(0, -1)} 至少 ${schema.minItems} 项`)
    if (schema.maxItems && args.length > schema.maxItems) errs.push(`${at.slice(0, -1)} 最多 ${schema.maxItems} 项`)
    args.forEach((v, i) => errs.push(...check(v, schema.items, `${at.slice(0, -1)}[${i}].`)))
  } else if (schema.type === 'string') {
    if (typeof args !== 'string') errs.push(`${at.slice(0, -1)} 应该是字符串`)
    else if (schema.enum && !schema.enum.includes(args)) errs.push(`${at.slice(0, -1)} 只能是 ${schema.enum.join(' / ')}`)
  } else if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof args !== 'number' || !Number.isFinite(args)) errs.push(`${at.slice(0, -1)} 应该是数字`)
    else if (schema.enum && !schema.enum.includes(args)) errs.push(`${at.slice(0, -1)} 只能是 ${schema.enum.join(' / ')}`)
    else if (schema.minimum !== undefined && args < schema.minimum) errs.push(`${at.slice(0, -1)} 不能小于 ${schema.minimum}`)
    else if (schema.maximum !== undefined && args > schema.maximum) errs.push(`${at.slice(0, -1)} 不能大于 ${schema.maximum}`)
  } else if (schema.type === 'boolean' && typeof args !== 'boolean') errs.push(`${at.slice(0, -1)} 应该是 true 或 false`)
  return errs
}

function tool(def) {
  return {
    ...def,
    output: { schema: ANY, render: def.render || ((args, value) => text(value.text)) },
    async execute(args, exec) {
      const errs = check(args ?? {}, def.parameters)
      if (errs.length) throw fixable(errs.join('；'))
      try {
        return await def.run(args ?? {}, exec)
      } catch (err) {
        if (err?.code !== 'login_required') throw err
        // 没登录：记下这位导演，登录成功后通知它；卡片看到记号会在原地给登录按钮
        waitLogin(exec)
        throw Object.assign(new Error(`${LOGIN_MARK}${err.message.replace(LOGIN_MARK, '')}。卡片上已经给了用户登录按钮，不用再调用 lovideo_setup；用户登录后你会收到「[lovideo 通知] 用户已经登录」，到时直接重做这一步。`), { code: 'login_required' })
      }
    },
  }
}

// 插件启动时记下宿主，卡片上的操作（比如改时长）要能叫醒这部片子所在会话的导演
let hostCtx = null
export const setHostCtx = ctx => { hostCtx = ctx }

/** 给这部片子的导演发一条消息（会话不在了就什么都不做）；返回有没有发出去 */
export function askDirector(work, msg) {
  let live
  try {
    live = work.sessionId ? hostCtx?.get('agents')?.get(work.sessionId) : undefined
  } catch {
    live = undefined
  }
  const agent = live || watchers.get(work.id)
  if (!agent) return false
  followup(agent, msg)
  return true
}

// 列过推荐风格的会话（会话 id → 导演）；DSH 重启后句柄会失效，所以优先用会话当前活着的导演
const pickers = new Map()

/** 用户在推荐卡片上点了一个风格：告诉这个会话的导演用它（会话不在了返回 false） */
export function pickStyle(sessionId, s) {
  let live
  try {
    live = hostCtx?.get('agents')?.get(sessionId)
  } catch {
    live = undefined
  }
  const agent = live || pickers.get(sessionId)
  if (!agent) return false
  followup(agent, `[lovideo 通知] 用户在推荐卡片上选了风格「${s.name}」（style: ${s.slug}）。还没出分镜就用它出分镜；这个会话里已经用别的风格出过分镜的，带上那部片子的 work_id 换成这个风格重出一版，口播和片长不变。不用再问用户，出完用一句话说明。`)
  return true
}

/** 制作完成时叫醒导演，让它告诉用户（不在对话里时什么都不做） */
export const watchers = new Map()
function watch(workId, exec) {
  if (exec?.agent && typeof exec.agent.followup === 'function') watchers.set(workId, exec.agent)
}

const workLine = w => `work_id: ${w.id}`

/* ---------- 工具 ---------- */

const setup = tool({
  name: 'lovideo_setup',
  description: '检查这台电脑能不能做 lovideo 视频：模型、渲染环境（浏览器、ffmpeg）、lovideo 账号、配音设置。用户第一次做视频、或制作报环境错误时调用；结果以卡片展示，用户在卡片上点按钮准备环境和登录。',
  parameters: { type: 'object', additionalProperties: false, properties: {} },
  async run(_args, exec) {
    const env = runtimeStatus()
    const s = readSettings()
    const vr = voiceReady(s)
    if (!s.account) waitLogin(exec)
    if (!vr.ready) waitVoice(exec)
    const m = modelInfo()
    const lines = [
      `模型：${m ? m.label : '没有可用模型'}`,
      `渲染环境：${env.ready ? '已就绪' : `缺 ${[!env.chrome.ok && '浏览器', !env.ffmpeg.ok && 'ffmpeg'].filter(Boolean).join('、')}，需要用户在卡片上点「准备」`}`,
      `lovideo 账号：${s.account ? '已登录（平台风格可用）' : '未登录（用平台风格要先登录，注册即免费；卡片上有登录按钮，用户登录后你会收到通知）'}`,
      `配音：${vr.ready ? (VOICE_NAMES[s.voice.provider] || s.voice.provider) : `未就绪（${vr.reason}；卡片上有「安装默认配音」按钮，安装完成后你会收到通知，请先等用户装好再进入制作流程）`}`,
      `配乐：${MUSIC_NAMES_T[s.music.provider] || s.music.provider}`,
      '（用户想切换更大的离线配音模型，或用豆包、ElevenLabs、火山等自己的服务时，随时可在设置里切换，或按 lovideo-setup 向导带他开通）',
      `我的风格：${listMine().filter(x => !x.draft).length} 个`,
    ]
    return { text: lines.join('\n'), ready: env.ready && vr.ready && Boolean(m), login: Boolean(s.account), voiceReady: vr.ready }
  },
})

const VOICE_NAMES = { local: '离线配音', system: '系统自带语音', doubao: '豆包语音', elevenlabs: 'ElevenLabs', openai: 'OpenAI 兼容', none: '不配音（只出字幕）' }
const MUSIC_NAMES_T = { local: '离线配乐（没下载时导演建议的配乐会跳过）', volcengine: '火山配乐', elevenlabs: 'ElevenLabs', none: '不配乐' }
// 卡片上能让用户填 Key 的服务
const KEY_SERVICES = { doubao: '豆包语音', elevenlabs: 'ElevenLabs', openai: 'OpenAI 兼容', volcengine: '火山配乐' }

// 等用户在卡片上填 Key 的会话（会话 id → 导演）
const keyWaiters = new Map()

/** 用户在「填 Key」卡片上填好、试听通过：叫醒这个会话的导演接着做 */
export function notifyKeyReady(sessionId, service) {
  if (!KEY_SERVICES[service]) return false
  let live
  try {
    live = hostCtx?.get('agents')?.get(sessionId)
  } catch {
    live = undefined
  }
  const agent = live || keyWaiters.get(sessionId)
  if (!agent) return false
  const done = service === 'volcengine' ? '火山配乐的 AK、SK 已经保存，配乐换成了火山配乐' : `${KEY_SERVICES[service]}的 Key 已经保存，试听念出来了，配音换成了${KEY_SERVICES[service]}`
  followup(agent, `[lovideo 通知] 用户在卡片上填好了 Key：${done}。接着做刚才要做的事（比如要用 ElevenLabs 配乐就调用 lovideo_configure 把 music_provider 设成 elevenlabs），不用再问 Key。`)
  return true
}

const configure = tool({
  name: 'lovideo_configure',
  description: '修改 lovideo 的配音、配乐设置：用哪家服务、配音声音；要用户填 API Key 时用 ask_keys 在对话里出一张卡片，用户自己把 Key 粘贴到卡片上（Key 不经过对话、你也看不到）。改完默认自动试听一句配音，确认能用；只改传了的项。',
  parameters: {
    type: 'object', additionalProperties: false,
    properties: {
      voice_provider: { type: 'string', enum: VOICE_PROVIDERS, description: '配音用什么：local 离线配音、doubao 豆包语音、elevenlabs、system 系统自带语音、openai OpenAI 兼容、none 不配音' },
      voice_id: { type: 'string', description: '配音声音的 ID（豆包形如 seed-tts-2.0/zh_female_vv_uranus_bigtts，ElevenLabs 是 voice_id）；不填用默认' },
      music_provider: { type: 'string', enum: MUSIC_PROVIDERS, description: '配乐用什么：local 离线配乐、volcengine 火山配乐、elevenlabs（每部片子要不要配乐由分镜卡上的开关定）' },
      ask_keys: {
        type: 'array', items: { type: 'string', enum: Object.keys(KEY_SERVICES) },
        description: '要用户填 Key 的服务：卡片上出现这些服务的输入框（doubao 豆包语音、elevenlabs ElevenLabs，配音配乐共用、openai OpenAI 兼容、volcengine 火山配乐的 AK 和 SK）。用户粘贴、保存，试听念出来了才切过去；填好后你会收到「[lovideo 通知] 用户在卡片上填好了 Key」。不要让用户把 Key 发在对话里',
      },
      test_voice: { type: 'boolean', description: '改完试听一句配音，默认是' },
      test_music: { type: 'boolean', description: '改完试做一首 30 秒配乐（会按配乐服务的价格计费），默认否' },
    },
  },
  async run(frozen, exec) {
    // 宿主交来的参数是冻结的，下面要删掉几项，先复制一份
    const args = { ...frozen }
    const asks = [...new Set(args.ask_keys || [])]
    if (asks.length && exec?.agent && typeof exec.agent.followup === 'function') keyWaiters.set(exec.agent.id, exec.agent)
    // 还等着用户填 Key 的服务先不切过去：卡片上保存、试听念出来了才切（免得切到一个没 Key 的服务）
    const before = readSettings()
    const keyless = p => asks.includes(p) && !(p === 'volcengine' ? before.keys.volcAk && before.keys.volcSk : before.keys[p])
    if (keyless(args.voice_provider)) delete args.voice_provider
    if (keyless(args.music_provider)) delete args.music_provider
    const target = args.voice_provider || readSettings().voice.provider
    updateSettings({
      voice: {
        ...(args.voice_provider ? { provider: args.voice_provider } : {}),
        ...(args.voice_id ? { voices: { [target]: args.voice_id } } : {}),
      },
      ...(args.music_provider ? { music: { provider: args.music_provider } } : {}),
    })
    const s = readSettings()
    const tail = k => (s.keys[k] ? `••••${s.keys[k].slice(-4)}` : '没填')
    const lines = [
      `配音：${VOICE_NAMES[s.voice.provider] || s.voice.provider}${s.voice.voices[s.voice.provider] ? `（声音 ${s.voice.voices[s.voice.provider]}）` : ''}`,
      `配乐：${MUSIC_NAMES_T[s.music.provider] || s.music.provider}`,
      `Key：豆包 ${tail('doubao')}，ElevenLabs ${tail('elevenlabs')}，火山配乐 ${tail('volcAk')} / ${tail('volcSk')}，OpenAI 兼容 ${tail('openai')}`,
    ]
    if (asks.length) {
      // 卡片要从结果里找到这个会话，用户填好后叫醒这里的导演
      const session = exec?.agent?.id ? `session_id: ${exec.agent.id}\n` : ''
      return { text: `${session}已在对话里出了填 Key 的卡片：${asks.map(k => KEY_SERVICES[k]).join('、')}。用一句话请用户把 Key 粘贴到卡片上（不要让用户发在对话里），然后停下等通知。\n${lines.join('\n')}` }
    }
    const tmp = ensureDir(tmpDir())
    if (args.test_voice !== false && !['none', 'local'].includes(s.voice.provider)) {
      try {
        const sec = await speak('你好，这是 lovideo 的配音试听。', join(tmp, `configure-voice-${Date.now()}.wav`), voiceConfig(s))
        lines.push(`配音试听：成功（${sec.toFixed(1)} 秒）`)
      } catch (e) {
        lines.push(`配音试听：失败，${e.message}`)
      }
    }
    if (['doubao', 'elevenlabs'].includes(s.voice.provider)) {
      try {
        const list = await voiceCatalog(s.voice.provider)
        lines.push(`可选声音（voice_id ｜ 名字）：\n${list.slice(0, 30).map(v => `- ${v.id} ｜ ${v.name}${v.gender ? ` ${v.gender}` : ''}${v.note ? ` · ${v.note}` : ''}`).join('\n')}`)
      } catch (e) {
        lines.push(`读取声音列表失败：${e.message}`)
      }
    }
    if (args.test_music) {
      try {
        const r = await generateMusic({ brief: '轻快温暖的钢琴小品', mood: 'light warm piano, soft pads, curious, 90 bpm', seconds: 30, out: join(tmp, `configure-music-${Date.now()}.wav`), settings: s })
        lines.push(`配乐试做：成功（${Math.round(r.seconds)} 秒）`)
      } catch (e) {
        lines.push(`配乐试做：失败，${e.message}`)
      }
    }
    return { text: lines.join('\n') }
  },
})

const styles = tool({
  name: 'lovideo_styles',
  description: '挑风格。分两步：① 不带 recommend 调用一次，拿到全部风格（编号、名字、用途、画幅、完整介绍）和所有风格封面拼成的总览图（编号和列表一致），看图、读介绍；② 按用户要讲的内容、受众和语气挑 1 到 3 个最合适的，带上 recommend 和每个的理由 why 再调用一次，卡片会显示封面，用户可以点选。推荐完用一句话请用户在卡片上点一个（或直接说），然后停下等；用户点了你会收到「[lovideo 通知] 用户在推荐卡片上选了风格」。③ 风格定了、出分镜前，只带 read（那个风格的 slug）再调用一次，读它的制作说明。',
  parameters: {
    type: 'object', additionalProperties: false,
    properties: {
      recommend: { type: 'array', items: { type: 'string' }, description: '第二步才填：要推荐的风格 slug，最多 3 个，按推荐程度排序。必须先不带它调用一次、看过全部风格' },
      read: { type: 'string', description: '出分镜前读用户选定的那个风格的制作说明（SKILL.md）：填它的 slug。看它画什么、怎么排版、支持哪些画幅、有没有固定的画面样子、配乐节奏怎么配，再按它规划镜头、写画面描述和配乐建议。只填这一项' },
      why: { type: 'array', items: { type: 'string' }, description: '和 recommend 一一对应（最多 3 项）：为什么这个风格适合这部片子（一句话，20 字以内，写给用户看，说画面和内容怎么对上）' },
    },
  },
  render: (args, value) => [
    ...text(value.text),
    ...(value.images || []).flatMap(im => [{ type: 'text', text: im.label }, { type: 'image', attachment: im.ref }]),
  ],
  async run(args, exec) {
    if (args.read) {
      const st = await resolveStyle(String(args.read)).catch(e => {
        throw fixable(`读不到风格「${args.read}」的制作说明：${e.message}`)
      })
      const md = String(st.skillMd || '')
      return { text: `风格「${st.name || st.slug}」的制作说明（SKILL.md${md.length > 24000 ? '，太长只给前 24000 字' : ''}）。制作的细节由每段的制作模型照它做；你只用它来规划：镜头怎么分、画面描述写什么、整片画面方向要不要写、配乐节奏。\n\n${md.slice(0, 24000)}` }
    }
    const { platform, mine, offline } = await listStyles('zh')
    const all = [...mine.filter(s => !s.draft), ...platform]
    const sessionKey = exec?.agent?.id || null
    // 卡片上点选风格时要找到这个会话的导演：会话 id 写进结果，卡片从结果里取
    const session = sessionKey ? `session_id: ${sessionKey}\n` : ''
    if (exec?.agent && typeof exec.agent.followup === 'function') pickers.set(exec.agent.id, exec.agent)
    const recommend = args.recommend || []
    if (recommend.length) {
      if (recommend.length > 3) throw fixable('recommend 最多 3 项')
      // 没看过全部风格就推荐，等于瞎猜：先让它看
      if (sessionKey && !seenStyles.has(sessionKey)) throw fixable('先不带 recommend 调用一次 lovideo_styles，看完全部风格的总览图和介绍，再按内容推荐')
      const unknown = recommend.filter(r => !all.some(s => s.slug === r))
      if (unknown.length) throw fixable(`没有这些风格：${unknown.join('、')}，从 lovideo_styles 给的列表里挑`)
      const why = args.why || []
      if (why.length > 3) throw fixable('why 最多 3 项')
      if (why.length !== recommend.length || why.some(w => !String(w).trim())) throw fixable('why 要和 recommend 一一对应，每个风格写一句为什么适合')
      const names = recommend.map((slug, i) => `「${all.find(s => s.slug === slug).name}」（${why[i]}）`)
      return { text: `${session}已在卡片上推荐：${names.join('、')}。请用户在卡片上点一个，然后停下等。`, recommend, why }
    }
    const note = offline ? '（现在连不上 lovideo.ai，平台风格列表用的是缓存或为空）\n' : ''
    const login = readSettings().account ? '' : '（用户还没登录 lovideo：平台风格要登录后才能用，可以先用 lovideo_setup 让用户登录）\n'
    const lines = all.map((s, i) => [
      `#${i + 1} ${s.slug} | ${s.name} | ${s.source === 'mine' ? '我的风格' : s.use || ''} | ${(s.aspects || ['16:9']).join(' ')}${s.gpu ? ' | 3D 绘制（较慢）' : ''}`,
      s.description ? `   ${String(s.description).replace(/\s+/g, ' ').trim()}` : '',
    ].filter(Boolean).join('\n'))
    const seen = await styleImages(all, exec)
    if (sessionKey) seenStyles.add(sessionKey)
    const how = '挑法：先想清楚这部片子讲什么、给谁看、要什么语气，再对照总览图里的画面和下面的介绍找最贴的；用途只是参考，画面气质和内容对得上最重要。用户选了画幅（16:9 横版、9:16 竖版、3:4 竖版）就只挑支持那个画幅的，每个风格后面列着它能做的画幅。挑好后带 recommend 和 why 再调用一次。'
    return {
      text: `${session}${note}${login}共 ${all.length} 个风格。${seen.note}\n${how}\n\n${lines.join('\n')}`,
      images: seen.images,
      recommend: [],
    }
  },
})

/** 在这个会话里看过全部风格的导演（推荐前必须看过） */
const seenStyles = new Set()

/**
 * 把所有风格的封面拼成总览图交给导演看。当前模型不能看图、或拼图失败时只给文字，并说明原因。
 * @returns {Promise<{ images: { label: string, ref: object }[], note: string }>}
 */
async function styleImages(list, exec) {
  try {
    const attachments = hostCtx?.get('attachments')
    const llm = hostCtx?.get('llm')
    const routed = exec?.agent?.session?.requestHeader?.()?.config
    const provider = routed?.provider ?? exec?.agent?.options?.provider
    const model = routed?.model ?? exec?.agent?.options?.model
    if (!attachments || !llm || !provider || !model) return { images: [], note: '' }
    const info = await llm.resolveModelInfo(provider, model, exec.signal)
    if (!info?.inputModalities?.includes('image')) return { images: [], note: '（当前模型不能看图，只能按文字介绍挑）' }
    const sheets = await styleSheets(list)
    const images = []
    for (const s of sheets) {
      const ref = await attachments.saveImage({ data: readFileSync(s.file), mediaType: 'image/jpeg', name: `lovideo-styles-${s.from}-${s.to}.jpg` })
      images.push({
        label: `风格总览图：#${s.from} 到 #${s.to}`,
        ref: { attachmentId: ref.attachmentId, mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height, ...(ref.name ? { name: ref.name } : {}) },
      })
    }
    return { images, note: `下面附了 ${images.length} 张总览图，每格是一个风格的封面，左下角是编号。` }
  } catch (e) {
    return { images: [], note: `（总览图这次没拼出来：${String(e?.message || e).slice(0, 80)}；先按文字介绍挑）` }
  }
}

// 分镜的硬性上限（超了整版退回，和网站一样）：画面描述 200 字、一句口播 60 字
const DESCRIPTION_MAX = 200
const SENTENCES_MAX = 6
const SENTENCE_MIN_HAN = 8
const SCREEN_TEXT_MAX = 14

const SCENE = {
  type: 'object', additionalProperties: false, required: ['title', 'description', 'narration'],
  properties: {
    title: { type: 'string', description: '这一镜的标题，4 到 12 个字' },
    description: { type: 'string', description: `这一镜的画面，写给制作看（它只看得到这一镜）。最多 ${DESCRIPTION_MAX} 个字，超了整版退回。写法：按口播的句子顺序，一句口播对一个画面动作（什么东西出现、怎么动），用分号隔开；不写一长串镜头调度，不写画不完的东西。同一个东西各镜用同一个名字` },
    narration: { type: 'array', items: { type: 'string' }, description: `这一镜的口播，一句一项，按念的顺序，最多 ${SENTENCES_MAX} 句。每句都是带具体信息的完整句子：最多 ${SENTENCE_MAX} 个字符（长句在自然停顿处拆成两项），最少 ${SENTENCE_MIN_HAN} 个汉字（「慢慢来。」这种凑数的短句并进相邻的句子），不合格整版退回。数字写阿拉伯数字。不要旁白就给空数组。全片口播总字数约等于「片长秒数 × 3.5」，连数字和标点一起算（10 秒约 35 字、30 秒约 105 字、60 秒约 210 字；英文每秒约 2.2 个词），按镜头分下去；30 秒以上的片子每镜至少 15 秒` },
    screen_text: { type: 'array', items: { type: 'string' }, description: `这一镜屏幕上要出现的字：标题、标签、关键数字，最多 8 条、每条最多 ${SCREEN_TEXT_MAX} 个字，按出现的顺序。用词和口播里的说法一致（口播说「马龙峰 4122 米」，屏幕就写「马龙峰 4122 米」）。每条字要在画面上停够时间才读得完（约 1.5 秒加每个字 0.2 秒），所以宁少勿多：一句口播最多配一两条。不需要屏幕文字就不填` },
    seconds: { type: 'number', description: '只在没有口播时填：这一镜几秒（15 到 60）。有口播时不用填，长度由口播念完的时间决定' },
    media: { type: 'array', items: { type: 'string' }, description: `这一镜要用的用户自己的图（照片、截图、图表），填用户拖进对话的附件的绝对路径，最多 ${MEDIA_PER_SCENE} 张，按画面里出现的顺序。只放用户给的图，不要放网上找的或生成的；没有就不填。画面描述里写清每张图在这一镜里怎么用（比如「先满屏显示门店照片，再推近招牌」）` },
  },
}

/** 一条事实里的数字（「4122 米」「7.4 亿」「95%」里的 4122、7.4、95）；年份和一位数不查 */
const numbersIn = text => (String(text).match(/\d+(?:\.\d+)?/g) || []).filter(n => n.length >= 2 && !/^(19|20)\d\d$/.test(n))

const plan = tool({
  name: 'lovideo_plan',
  description: '出分镜或改分镜（每次都给完整的分镜）。先把用户给的事实列进 facts，再排镜头，每条事实都要落到某一镜的口播或屏幕文字里。镜头少而长：大约每 15 到 25 秒一镜，一镜里按口播顺序装好几个画面变化，不要给单独一个节拍或标题卡开一镜。分镜以卡片展示给用户，卡片上有「确认开拍」按钮，卡片自己会请用户审阅，调用后这一轮就结束，不要再问要不要开拍。只在用户确认（点按钮或明确说开拍）后才调用 lovideo_produce；改分镜就带上 work_id 再调用一次本工具。成片已经做好后，用户只想改某几镜（字幕、口播、重画、裁短、调顺序）时不要用本工具，用 lovideo_revise；改分镜后重新开拍时，没改动的镜头会自动沿用。',
  parameters: {
    type: 'object', additionalProperties: false, required: ['title', 'style', 'aspect', 'duration', 'direction', 'scenes', 'voice', 'music', 'subtitles'],
    properties: {
      work_id: { type: 'string', description: '改已有作品的分镜时填；新片子不填' },
      title: { type: 'string', description: '片名' },
      style: { type: 'string', description: '风格 slug（来自 lovideo_styles）' },
      aspect: { type: 'string', enum: Object.keys(ASPECTS), description: '画幅，必填：16:9 横版、9:16 竖版、3:4 竖版。用户这条消息里写了「竖版」「横版」或比例，就照用户写的（只说「竖版」是 9:16）；没写就用输入框里选的；都没有就用 3:4（风格不支持 3:4 时用它的第一个画幅）。改分镜时照原来的填。只能填这个风格支持的画幅' },
      duration: { type: 'integer', description: `目标片长（秒），${FILM_DURATIONS[0]} 到 ${FILM_DURATIONS.at(-1)}。用户这条消息里写了片长（「30 秒」「一分钟」）就照用户写的，取 ${FILM_DURATIONS.join('、')} 里最近的一档；没写就用输入框里选的秒数；都没有就 ${DEFAULT_DURATION}。这是目标不是指标：素材撑不满就做短一点，不要凑；镜头数不超过「片长 ÷ ${MIN_SHOT_SEC}」` },
      subtitles: { type: 'boolean', description: '要不要字幕（字幕就是口播原文）。有配音时一般要；用户说不要就 false' },
      voice: {
        type: 'object', additionalProperties: false, required: ['use', 'why'],
        description: '你对这部片子要不要口播配音的建议。卡片上用户可以直接改',
        properties: {
          use: { type: 'boolean', description: '要不要配音' },
          why: { type: 'string', description: '一句话理由，给用户看（15 字以内），比如「讲解片，靠口播讲清楚」' },
        },
      },
      music: {
        type: 'object', additionalProperties: false, required: ['use', 'brief', 'prompt'],
        description: '你对这部片子要不要背景配乐的建议，以及配什么样的。不建议配乐时也要写 brief 和 prompt（用户打开开关就按它生成）。卡片上用户可以直接改',
        properties: {
          use: { type: 'boolean', description: '建议配乐填 true' },
          brief: { type: 'string', description: '给用户看的一句中文：什么样的配乐、为什么（30 字以内），例如「轻快的钢琴小品，托住好奇的科普节奏」' },
          prompt: { type: 'string', description: '给配乐模型的英文描述：曲风、乐器、情绪、速度，只要纯器乐，例如「calm lo-fi piano, soft pads, warm and curious, 80 bpm, instrumental」' },
        },
      },
      facts: { type: 'array', items: { type: 'string' }, description: '这部片子要讲的事实（最多 16 条），从用户的话和资料里一条条摘出来，数字、名字照原样（例如「马龙峰海拔 4122 米」「2023 年 12 月 6 日开业」）。出分镜前先列它，再把每一条安排进某一镜的口播或屏幕文字；带数字的事实如果哪儿都没用上，分镜会被退回（确实不讲就从这里删掉）。用户没给具体事实就不填' },
      direction: { type: 'string', description: '整片的画面设定，必填，60 到 400 个字，用用户的语言写。每一镜由单独的制作模型画，都靠它画成同一部片子：贯穿各镜的主体长什么样、在画面的什么位置；主色、强调色各是什么、用在哪；字放在哪、多大；镜头怎么走、节奏快慢。后一镜接着前一镜的画面时在这里写明（比如「全片是同一张线路图，一镜一镜往上加线」）。照风格的制作说明写，不要和它冲突' },
      scenes: { type: 'array', items: SCENE, description: '镜头列表，1 到 20 镜' },
      note: { type: 'string', description: '这一版改了什么（改分镜时填，会显示在卡片上）' },
    },
  },
  async run(args, exec) {
    // DSH 工具 PTC Schema 子集不支持 minimum/maximum/minItems/maxItems，范围校验统一放在这里执行
    if (!Number.isInteger(args.duration)) throw fixable('duration 应该是整数')
    if (args.duration < FILM_DURATIONS[0]) throw fixable(`duration 不能小于 ${FILM_DURATIONS[0]}`)
    if (args.duration > FILM_DURATIONS.at(-1)) throw fixable(`duration 不能大于 ${FILM_DURATIONS.at(-1)}`)
    if (!args.scenes.length) throw fixable('scenes 至少 1 项')
    if (args.scenes.length > 20) throw fixable('scenes 最多 20 项')
    if (Array.isArray(args.facts) && args.facts.length > 16) throw fixable('facts 最多 16 项')
    for (const [i, sc] of args.scenes.entries()) {
      if (Array.isArray(sc.screen_text) && sc.screen_text.length > 8) throw fixable(`scenes[${i}].screen_text 最多 8 项`)
    }
    const { platform, mine } = await listStyles('zh').catch(() => ({ platform: [], mine: listMine() }))
    const st = [...mine, ...platform].find(s => s.slug === args.style)
    if (!st) throw new Error(`没有风格「${args.style}」，先用 lovideo_styles 看可用的风格`)
    if (st.source === 'platform' && !readSettings().account) throw Object.assign(new Error('这是官方风格，需要先登录 lovideo（注册即免费）'), { code: 'login_required' })
    const cur = args.work_id ? requireWork(args.work_id) : null
    // 改分镜没说画幅就沿用这部片子原来的（导演按新时长、新风格重出时常常漏掉画幅）
    const keepAspect = cur?.aspect && (!st.aspects || st.aspects.includes(cur.aspect)) ? cur.aspect : null
    const aspect = args.aspect || keepAspect || defaultAspect(st.aspects || ['16:9'])
    if (st.aspects && !st.aspects.includes(aspect)) throw new Error(`风格「${st.name}」只支持 ${st.aspects.join('、')}`)
    // 用户在分镜卡上定过的（时长、配音、配乐、字幕）以用户为准，导演这一版给的不算
    const userSet = cur?.choices || {}
    // 输入框里可以填任意秒数，这里只把范围卡住
    const duration = userSet.duration ?? Math.max(FILM_DURATIONS[0], Math.min(FILM_DURATIONS.at(-1), Math.round(Number(args.duration) || DEFAULT_DURATION)))
    const maxShots = Math.max(1, Math.floor(duration / MIN_SHOT_SEC))
    if (args.scenes.length > maxShots) throw fixable(`片长 ${duration} 秒最多 ${maxShots} 镜（每镜至少 ${MIN_SHOT_SEC} 秒，一镜里可以有好几个画面变化），把相邻的镜头合并后再出分镜`)
    // 以内容为准：有口播的镜头，长度就是口播念完的时间（不再按导演给的秒数把画面拉长空转）
    // 用户的图：先查路径和格式，有问题和下面的硬性约束一起退回
    const mediaProblems = []
    const sceneMediaList = args.scenes.map((s, i) => {
      const r = sceneMedia(s.media, `第 ${i + 1} 镜`)
      mediaProblems.push(...r.problems)
      return r.media
    })
    const scenes = args.scenes.map((s, i) => {
      // 口播一句一项（和网站一样）；给了一整段字符串也按句末标点切开
      const sentences = (Array.isArray(s.narration) ? s.narration.map(x => String(x || '').trim()).filter(Boolean) : sentencesOf({ narration: s.narration }))
      const narration = joinSentences(sentences)
      const talk = sentences.length ? estimateSeconds(sentences) + 0.15 + 0.25 * (sentences.length - 1) + 0.4 : 0
      const texts = (Array.isArray(s.screen_text) ? s.screen_text : []).map(x => String(x || '').trim()).filter(Boolean)
      // 屏幕文字按网站的格式存成 copy（风格的准备脚本和制作都读它）
      const copy = Object.fromEntries(texts.map((x, k) => [`text${k + 1}`, x]))
      return { id: `shot-${i + 1}`, title: s.title, description: String(s.description || '').trim(), narration, sentences, copy, media: sceneMediaList[i].map(m => ({ file: m.file })), seconds: Math.round(talk || Math.max(3, Math.min(90, Number(s.seconds) || MIN_SHOT_SEC))) }
    })
    // 下面几条都是给导演的硬性约束：小模型不卡就会写出画不完的描述、凑数的短句、丢掉用户给的数字
    const problems = [...mediaProblems]
    scenes.forEach((s, i) => {
      const n = [...s.description].length
      if (n > DESCRIPTION_MAX) problems.push(`第 ${i + 1} 镜的画面描述 ${n} 个字，最多 ${DESCRIPTION_MAX} 个：只留和口播一句对一句的画面动作，删掉镜头调度和画不完的细节`)
      if (s.sentences.length > SENTENCES_MAX) problems.push(`第 ${i + 1} 镜口播有 ${s.sentences.length} 句，一镜最多 ${SENTENCES_MAX} 句：合并短句`)
      const thin = s.sentences.filter(x => /[一-鿿]/.test(x) ? (x.match(/[一-鿿]/g) || []).length + (x.match(/\d/g) || []).length < SENTENCE_MIN_HAN : x.split(/\s+/).filter(Boolean).length < 3)
      if (thin.length && s.sentences.length > 1) problems.push(`第 ${i + 1} 镜这几句太短：${thin.map(x => `「${x}」`).join('')}。一句至少 ${SENTENCE_MIN_HAN} 个字，把它并进相邻的句子，或者补上具体内容`)
      const longText = Object.values(s.copy).filter(x => [...x].length > SCREEN_TEXT_MAX)
      if (longText.length) problems.push(`第 ${i + 1} 镜的屏幕文字太长：${longText.map(x => `「${x}」`).join('')}。每条最多 ${SCREEN_TEXT_MAX} 个字，观众来不及读长句`)
    })
    if ([...String(args.direction || '').trim()].length < 60) problems.push('direction（整片的画面设定）太短，至少 60 个字：写清贯穿各镜的主体长什么样、放在哪，主色和强调色，字的位置和大小，镜头怎么走。各镜分开画，全靠它画成同一部片子')
    const facts = (Array.isArray(args.facts) ? args.facts : []).map(x => String(x || '').trim()).filter(Boolean)
    const said = scenes.map(s => `${s.sentences.join(' ')} ${Object.values(s.copy).join(' ')}`).join(' ')
    const unused = facts.filter(f => numbersIn(f).length && !numbersIn(f).some(n => said.includes(n)))
    if (unused.length) problems.push(`facts 里这几条的数字没有出现在任何一镜的口播或屏幕文字里：${unused.map(x => `「${x}」`).join('')}。把它讲出来或写到屏幕上（数字写阿拉伯数字）；确实不讲就从 facts 里删掉`)
    if (problems.length) throw fixable(`${problems.join('；')}。改好后再出分镜`)
    // 一句太长：网站整版退回，这里也一样（字幕一屏放不下，句子的时间也不准）
    const long = scenes.flatMap((s, i) => s.sentences.filter(x => [...x].length > SENTENCE_MAX).map(x => `第 ${i + 1} 镜「${x.slice(0, 20)}…」${[...x].length} 字`))
    if (long.length) throw fixable(`这几句口播超过 ${SENTENCE_MAX} 个字符：${long.join('、')}。在自然停顿处拆成两句（narration 里两项）再出分镜`)
    // 口播太短的镜头会让画面空转：要么补上有信息量的内容，要么和相邻镜合并（只有一镜的短片不卡）
    if (scenes.length > 1) {
      const thin = scenes.map((s, i) => ({ i, s })).filter(({ s }) => s.narration && s.seconds < MIN_SHOT_SEC - 3)
      if (thin.length) throw fixable(`这几镜口播太短，画面会空转：${thin.map(({ i, s }) => `第 ${i + 1} 镜约 ${s.seconds} 秒`).join('、')}（每镜至少 ${MIN_SHOT_SEC} 秒）。给它们补上具体的事实、数字或例子（从用户给的资料或搜到的资料里找），或者和相邻的镜头合并；不要用空话凑字数`)
    }
    const est = scenes.reduce((n, s) => n + s.seconds, 0)
    // 直接告诉导演字数预算：中文每秒约 4.5 个字，所以「片长 × 4.5」就是全片口播的字数上限（短片最容易超）
    if (est > Math.max(duration * 1.15, duration + 3)) throw fixable(`这版分镜估计约 ${Math.round(est)} 秒，比目标片长 ${duration} 秒长。全片口播一共写约 ${Math.round(duration * 3.5)} 个字以内（配音每秒约 4 个字，逗号还要停顿，数字每一位算一个字），删掉信息量最少的句子后再出；用户给的事实尽量留着，删修饰和重复`)
    // 比目标短很多：提醒导演还能不能补有用的内容；补不了就保持短（不在这里报错，内容优先）
    const short = est < duration * 0.7 ? `这版约 ${Math.round(est)} 秒，比目标 ${duration} 秒短。如果用户给的资料里、或用 web_search 搜到的可靠资料里还有值得讲的具体内容，可以补进来再出一版；没有就保持现在的长度，不要凑。` : ''
    const pickOn = (key, suggested) => (typeof userSet[key] === 'boolean' ? userSet[key] : suggested)
    // 事实清单按网站的格式存成 inputs，每一镜的制作都看得到（屏幕上的数字照它写）
    const inputs = facts.map((value, k) => ({ key: `fact${k + 1}`, label: '', value }))
    const fields = {
      title: args.title, aspect, style: { slug: st.slug, name: st.name, source: st.source, cover: st.cover || null },
      duration,
      voice: { enabled: pickOn('voice', args.voice.use), suggested: args.voice.use, why: String(args.voice.why || '').slice(0, 40) },
      music: { enabled: pickOn('music', args.music.use), suggested: args.music.use, brief: String(args.music.brief || '').slice(0, 60), mood: String(args.music.prompt || '').slice(0, 300) },
      subtitles: { enabled: pickOn('subtitles', args.subtitles) },
      sessionId: exec?.agent?.id ?? null,
    }
    let work
    if (cur) {
      if (cur.status === 'producing') throw new Error('这部片子正在制作中，先暂停或等它做完再改分镜')
      work = await updateWork(cur.id, w => {
        // 配乐描述没变时，上一版生成好的配乐留着，开拍时直接沿用
        const keepMusic = w.music?.file && w.music.mood === fields.music.mood ? { file: w.music.file, seconds: w.music.seconds, model: w.music.model, source: w.music.source } : {}
        Object.assign(w, fields)
        Object.assign(w.music, keepMusic)
        w.plan = { revision: (w.plan?.revision || 0) + 1, scenes, inputs, direction: String(args.direction || '').trim().slice(0, 1200) || null, note: args.note || '', at: new Date().toISOString() }
        w.status = 'draft'
        return w
      })
    } else {
      work = createWork({ ...fields, plan: { revision: 1, scenes, inputs, direction: String(args.direction || '').trim().slice(0, 1200) || null, note: '', at: new Date().toISOString() } })
    }
    importMedia(workDir(work.id), sceneMediaList.flat())
    // 用户在卡片上点「确认开拍」时没有工具调用，做完也要能叫醒这位导演
    watch(work.id, exec)
    const secs = Math.round(est)
    const userNotes = Object.keys(userSet).map(k => ({ duration: `时长 ${userSet.duration} 秒`, voice: userSet.voice ? '要配音' : '不配音', music: userSet.music ? '要配乐' : '不配乐', subtitles: userSet.subtitles ? '要字幕' : '不要字幕' })[k]).filter(Boolean)
    const keep = work.film ? '上一版成片还在，现在照样能看、能导出；确认开拍后，没改动的镜头直接沿用，只改字幕或改短的镜头不重画，几十秒就换成新成片。' : ''
    return {
      text: `${workLine(work)}\n分镜 v${work.plan.revision}：${scenes.length} 镜，约 ${secs} 秒，${aspect}（目标 ${duration} 秒），风格「${st.name}」，${work.voice.enabled ? '配音' : '不配音'}、${work.music.enabled ? '配乐' : '不配乐'}、${work.subtitles.enabled ? '有字幕' : '无字幕'}。${userNotes.length ? `其中「${userNotes.join('、')}」是用户在卡片上定的，已照用户的来。` : ''}用户可以在卡片上改时长和这几个开关。${short}卡片已经展示给用户；等用户确认开拍再调用 lovideo_produce。${keep}`,
      work_id: work.id, revision: work.plan.revision,
    }
  },
})

const produce = tool({
  name: 'lovideo_produce',
  description: '开拍、暂停或继续制作。开拍后在用户电脑上后台制作（每段几十秒到几分钟），进度以卡片实时显示，用户可以继续聊天；做完会通知你。只在用户确认分镜后调用 start。',
  parameters: {
    type: 'object', additionalProperties: false, required: ['work_id'],
    properties: {
      work_id: { type: 'string' },
      action: { type: 'string', enum: ['start', 'pause', 'resume'], description: '默认 start' },
    },
  },
  async run(args, exec) {
    const w0 = requireWork(args.work_id)
    if (args.action === 'pause') {
      pauseProduction(w0.id)
      return { text: `${workLine(w0)}\n已暂停，做好的段都保留；用户说继续时用 action: resume。` }
    }
    const w = await startProduction(w0.id)
    watch(w.id, exec)
    const segs = w.plan.scenes.length
    return { text: `${workLine(w)}\n已经在用户电脑上开拍：${segs} 段，进度在卡片里实时显示。不要轮询；做完会有一条 lovideo 通知交给你，那时再告诉用户。` }
  },
})

const revise = tool({
  name: 'lovideo_revise',
  description: '修改做好的成片（用户说「第 2 镜太长」「第 3 镜字幕改成…」「把最后一镜挪到前面」「第 4 镜重画成…」「去掉配乐」「不要配音」「关掉字幕」时用）。配音、配乐、字幕的开关和卡片上的开关是同一个：关掉就不播放、导出也没有；片子没有配乐时打开配乐会按分镜里的配乐描述现做一首。裁短、挪位置、改字幕几秒就好；重画某一镜会在后台只重做那一段。更大的改动（换风格、加减镜头、改整体内容）请用 lovideo_plan 出新分镜。',
  parameters: {
    type: 'object', additionalProperties: false, required: ['work_id', 'ops'],
    properties: {
      work_id: { type: 'string' },
      ops: {
        type: 'array',
        description: '修改操作列表，1 到 20 项',
        items: {
          type: 'object', additionalProperties: false, required: ['op'],
          properties: {
            op: { type: 'string', enum: ['trim', 'move', 'caption', 'subtitles', 'voice', 'music', 'redraw'] },
            scene: { type: 'integer', description: '第几镜（从 1 开始）；subtitles / voice / music 不用' },
            seconds: { type: 'number', description: 'trim：这一镜改成几秒（只能变短）' },
            to: { type: 'integer', description: 'move：挪到第几个' },
            text: { type: 'string', description: 'caption：新的字幕文字' },
            show: { type: 'boolean', description: 'subtitles / voice / music：打开还是关掉' },
            brief: { type: 'string', description: 'redraw：这一镜要怎么改' },
          },
        },
      },
    },
  },
  async run(args, exec) {
    if (!args.ops.length) throw fixable('ops 至少 1 项')
    if (args.ops.length > 20) throw fixable('ops 最多 20 项')
    // 开关类的操作走和卡片同一套（配音、配乐要重新拼成片）
    const sw = args.ops.filter(o => ['voice', 'music', 'subtitles'].includes(o.op))
    const rest = args.ops.filter(o => !sw.includes(o))
    const lines = []
    if (sw.length) {
      await setSwitches(args.work_id, Object.fromEntries(sw.map(o => [o.op, o.show !== false])))
      lines.push(...sw.map(o => `${o.show !== false ? '打开' : '关掉'}${{ voice: '配音', music: '配乐', subtitles: '字幕' }[o.op]}`))
      if (!rest.length) {
        const w = requireWork(args.work_id)
        const making = w.remix && w.remix.state !== 'failed'
        return { text: `${workLine(w)}\n${lines.join('；')}。${making ? '正在做配乐，做好后成片自动更新，卡片里能看到进度。' : '成片已经更新，卡片里可以直接看。'}` }
      }
    }
    const r = await reviseFilm(args.work_id, rest)
    if (r.background) watch(args.work_id, exec)
    return { text: `${workLine(r.work)}\n${[...lines, ...r.done].join('；')}。${r.background ? '正在后台重画，卡片里能看到进度；做完会通知你。' : '成片已经更新，卡片里可以直接看。'}` }
  },
})

const exportTool = tool({
  name: 'lovideo_export',
  description: '把成片导出到用户电脑：MP4（可选清晰度、是否把字幕烧进画面）和/或剪映工程文件夹。用户说「在剪映里打开」「导到剪映」「用剪映精剪」时用 open_in_jianying：直接导入这台电脑的剪映草稿列表并打开剪映。只要有过成片就能导出：分镜改了还没重新开拍时，导出的是上一版成片。',
  parameters: {
    type: 'object', additionalProperties: false, required: ['work_id'],
    properties: {
      work_id: { type: 'string' },
      format: { type: 'string', enum: ['mp4', 'jianying', 'both'], description: '默认 mp4' },
      quality: { type: 'string', enum: ['720', '1080', '2160'], description: 'MP4 清晰度，默认 1080' },
      burn_subtitles: { type: 'boolean', description: '把字幕烧进画面，默认是' },
      open_in_jianying: { type: 'boolean', description: '在这台电脑的剪映专业版里打开（导入草稿并打开剪映）；给了它就不导出文件，format 等参数不用填' },
    },
  },
  timeoutMs: 900_000,
  async run(args) {
    if (args.open_in_jianying) {
      // 剪映正开着时只导入、不替用户关掉剪映；要重开由用户在卡片上点「在剪映中打开」确认
      const r = await openInJianying(args.work_id, { restart: false })
      return { text: `${workLine(requireWork(args.work_id))}\n${r.launched ? `已在剪映中打开：草稿「${r.name}」在剪映草稿列表最上面。` : `已导入剪映草稿「${r.name}」。剪映正开着，关掉重开就能在草稿列表里看到；也可以在卡片上点「在剪映中打开」，我帮用户重开。`}` }
    }
    await startExport(args.work_id, { format: args.format || 'mp4', quality: args.quality || '1080', burn: args.burn_subtitles !== false })
    const w = await waitExport(args.work_id)
    if (w.exporting?.state !== 'done') throw new Error(w.exporting?.error || '导出没完成')
    const lines = w.exporting.results.map(r => (r.kind === 'mp4' ? `MP4（${r.quality}${r.burned ? '，字幕已烧进画面' : ''}）：${r.path}` : (r.imported ? `剪映工程：已放进剪映草稿列表「${r.imported.name}」，打开剪映就能看到（文件夹：${r.path}）` : `剪映工程：${r.path}（退出剪映后双击里面的 ${r.installer} 导入）`)))
    return { text: `${workLine(w)}\n导出完成：\n${lines.join('\n')}` }
  },
})

const works = tool({
  name: 'lovideo_works',
  description: '列出用户最近的 lovideo 作品（标题、状态、work_id），用户说「改一下上次那部」时用来找作品。',
  parameters: { type: 'object', additionalProperties: false, properties: { limit: { type: 'integer', description: '最多几部，默认 10' } } },
  async run(args) {
    const list = listWorks().filter(w => !w.hidden).slice(0, Math.min(30, args.limit || 10))
    const STATUS = { draft: '分镜待确认', producing: '制作中', paused: '已暂停', done: '已完成', failed: '失败' }
    return { text: list.length ? list.map(w => `- ${w.id} | ${w.title} | ${STATUS[w.status] || w.status}${w.status !== 'done' && w.film ? '（上一版成片可看可导出）' : ''} | ${w.style?.name || ''} | ${w.plan?.scenes?.length || 0} 镜 | ${w.updatedAt.slice(0, 16).replace('T', ' ')}`).join('\n') : '还没有作品。' }
  },
})

const distill = tool({
  name: 'lovideo_distill',
  description: '把用户给的参考视频（或图片）蒸馏成用户自己的风格：在这台电脑上看参考、写画法、出横竖两条样片（几分钟），以卡片展示；用户满意后用 action: save 保存进「我的风格」。参考文件用用户拖进对话的附件的绝对路径。',
  parameters: {
    type: 'object', additionalProperties: false, required: ['action'],
    properties: {
      action: { type: 'string', enum: ['start', 'save'] },
      reference: { type: 'string', description: 'start：参考视频或图片的绝对路径' },
      name: { type: 'string', description: 'start：风格名字' },
      brief: { type: 'string', description: 'start：用户想保留的特点' },
      slug: { type: 'string', description: 'save：要保存的风格（start 返回的 slug）' },
    },
  },
  async run(args) {
    if (args.action === 'save') {
      const s = saveDistilled(args.slug)
      return { text: `style_slug: ${s.slug}\n已保存进「我的风格」：${s.name}。以后出分镜时可以直接用 style: ${s.slug}。` }
    }
    if (!args.reference || !isAbsolute(args.reference) || !existsSync(args.reference)) throw new Error('reference 要给参考文件的绝对路径（用户拖进对话的附件）')
    const s = await startDistill({ reference: args.reference, name: args.name, brief: args.brief })
    return { text: `style_slug: ${s.slug}\n开始蒸馏「${s.name}」：看参考 → 写画法 → 出横竖样片，进度在卡片里。完成后卡片上会显示样片，用户点「保存」或让你调用 action: save。` }
  },
})

export const TOOLS = [setup, configure, styles, plan, produce, revise, exportTool, works, distill]

/** 作品从制作中变成完成或失败时，通知调用过工具的导演 */
export function notifyDone(prev, work, ctx) {
  if (!work || !prev || prev.status !== 'producing' || work.status === 'producing') return
  // 先找这部片子所在会话当前活着的导演（DSH 重启后手里的句柄会失效），找不到再用开拍时记下的
  let live
  try {
    live = work.sessionId ? ctx?.get('agents')?.get(work.sessionId) : undefined
  } catch {
    live = undefined
  }
  const agent = live || watchers.get(work.id)
  watchers.delete(work.id)
  if (!agent) return
  const secs = work.film?.duration ? Math.round(work.film.duration) : null
  const needLogin = work.status === 'failed' && /登录/.test(work.job?.error || '')
  // 因为没登录做不了：登录成功后同一位导演会再收到通知，接着重新开拍
  if (needLogin) loginWaiters.set(agent.id ?? randomUUID(), agent)
  const msg = work.status === 'done'
    ? `[lovideo 通知] ${workLine(work)}《${work.title}》做好了${secs ? `，${secs} 秒` : ''}。卡片里已经可以播放。请用一两句话告诉用户：可以直接在卡片里看，想改哪里直接说（裁短、换顺序、改字幕、重画某一镜），或者导出 MP4 / 剪映工程。`
    : needLogin
      ? `[lovideo 通知] ${workLine(work)}《${work.title}》没能开始：这个官方风格要先登录 lovideo（注册即免费）。请调用 lovideo_setup 给用户登录卡片，用一句话请用户登录；用户登录后你会收到通知，到时调用 lovideo_produce（action: start）重新开拍。`
      : work.status === 'failed'
        ? `[lovideo 通知] ${workLine(work)}《${work.title}》制作失败：${work.job?.error || '原因不明'}。请告诉用户原因，并给出下一步（例如重试、换风格或检查渲染环境）。`
        : null
  if (msg) followup(agent, msg)
}

export { narrationText }
