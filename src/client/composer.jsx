// 「lovideo 导演」模式的输入框：模式下拉选成 lovideo 导演、会话还是空白的时候，
// 输入框工具栏多出「风格（含画幅）」和「片长」两个选项，输入框下面是我的作品、我的收藏、官方风格。
// 标准模式下这些都不出现，和原版 DeepSeek Harness 一样。
// 选的东西按会话存到插件后端；用户发出第一句话时，后端把它作为说明交给导演（见 host/composer.js）。
// 配音、配乐、字幕不在这里选：导演出分镜时建议，用户在分镜卡上改。
import * as React from 'react'
import { api, fileUrl, subscribe, useLive } from './api.js'
import { MoreStylesOnWeb, Styles, durLabel, fmtSec } from './ui.jsx'
import { coverOf } from './cards.jsx'
import { StyleTile, seedFavorites, useFavorites } from './tiles.jsx'
import { openManager, takeStylePick } from './host.js'
import { lang, t, useT } from './i18n.js'
import { ASPECT_ORDER, ASPECT_SHAPE, DEFAULT_ASPECT, aspectPlatforms, defaultAspect } from './platforms.js'

// 宿主页面里的 react-dom（和宿主共用同一个 React）；拿不到时风格墙就不画，输入框里的两个选项照常可用
let portal = null
try {
  // eslint-disable-next-line global-require
  portal = require('react-dom').createPortal
} catch {
  portal = null
}


export const LOVIDEO_PRESET = 'lovideo'
const MIN = 10
const MAX = 300
const TICKS = [10, 60, 120, 180, 240, 300]
const BATCH = 24


/* ---------- 风格列表：按需刷新，收到后端目录更新推送时同步刷新 ---------- */

const STYLES_STALE_MS = 5000
let stylesData = null
let stylesAt = 0
let stylesP = null
const stylesSubs = new Set()
let offStylesSse = null

const emitStyles = () => {
  for (const fn of stylesSubs) fn()
}

function loadStyles({ force = false } = {}) {
  if (!force && stylesData && Date.now() - stylesAt < STYLES_STALE_MS) return Promise.resolve(stylesData)
  if (!stylesP || force) {
    const req = api('styles').then(r => {
      if (stylesP === req) stylesP = null
      stylesData = r
      stylesAt = Date.now()
      seedFavorites(r.favorites)
      for (const st of stores.values()) st.syncStyles(r)
      emitStyles()
      return r
    }, e => {
      if (stylesP === req) stylesP = null
      throw e
    })
    stylesP = req
  }
  return stylesP
}

function subscribeStyles(fn) {
  stylesSubs.add(fn)
  if (!offStylesSse) {
    offStylesSse = subscribe(msg => {
      if (msg.type === 'styles') loadStyles({ force: true }).catch(() => {})
    })
  }
  return () => {
    stylesSubs.delete(fn)
    if (!stylesSubs.size && offStylesSse) {
      offStylesSse()
      offStylesSse = null
      // 离开开拍页期间可能错过目录更新推送，下次回来时重新拉一次
      stylesAt = 0
    }
  }
}

function useStyles(active = true) {
  const data = React.useSyncExternalStore(subscribeStyles, () => stylesData)
  React.useEffect(() => {
    if (!active) return
    loadStyles().catch(() => {
      if (!stylesData) {
        stylesData = { platform: [], mine: [], offline: true }
        emitStyles()
      }
    })
  }, [active])
  return data
}
const allStyles = r => [...(r?.mine || []).filter(s => !s.draft), ...(r?.platform || [])]

/* ---------- 每个会话一份开局条件：先改界面，停 300ms 再存，免得拖动时一直发请求 ---------- */

const ASPECT_LIST = ['16:9', '9:16', '3:4']
// 「导演推荐」：没指定风格，先按全部画幅算；浮层里再按现有风格收窄（见 AspectPanel），名字显示时按界面语言取（见 StyleChip）
const AUTO = { slug: null, name: null, cover: null, aspects: ASPECT_LIST }

const stores = new Map()

function storeFor(sessionId) {
  let st = stores.get(sessionId)
  if (st) return st
  let state = { ready: false, ...AUTO, aspect: DEFAULT_ASPECT, duration: 30 }
  const subs = new Set()
  let timer = null
  let started = false
  // 从管理页「用这个风格开拍」带进来的风格：比这个会话存过的、上次用的都优先
  let preferred = null
  const emit = () => {
    for (const fn of subs) fn()
  }
  const save = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      api('composer', { sessionId, brief: { slug: state.slug, aspect: state.aspect, duration: state.duration } }).catch(() => {})
    }, 300)
  }
  const pick = (s, extra = {}) => {
    const aspects = s.aspects?.length ? s.aspects : ['16:9']
    const aspect = aspects.includes(extra.aspect) ? extra.aspect : aspects.includes(state.aspect) ? state.aspect : defaultAspect(aspects)
    return { slug: s.slug, name: s.name, cover: coverOf(s), aspects, aspect }
  }
  st = {
    get: () => state,
    subscribe: fn => {
      subs.add(fn)
      return () => subs.delete(fn)
    },
    /**
     * 打开时：这个会话存过就用存的；新会话的风格是「导演推荐」（不沿用上次的风格，免得导演以为用户选好了），
     * 画幅和片长沿用上次的；从管理页带着风格来的用那个风格
     */
    start() {
      if (started) return
      started = true
      // 风格列表读不到（没网、网站连不上）也照常显示：按「导演推荐」来
      const styles = loadStyles().catch(() => null)
      api(`composer?session=${encodeURIComponent(sessionId)}`).then(async c => {
        const want = c.brief || c.defaults || {}
        const duration = Number.isInteger(want.duration) ? Math.min(MAX, Math.max(MIN, want.duration)) : 30
        const aspect = ASPECT_LIST.includes(want.aspect) ? want.aspect : DEFAULT_ASPECT
        // 指定了风格（这个会话选过、或从管理页带来）才要等风格列表；默认的「导演推荐」马上显示
        const slug = preferred || c.brief?.slug || null
        const list = slug ? allStyles(await styles) : []
        const forced = preferred ? list.find(x => x.slug === preferred) : null
        preferred = null
        const s = forced || (c.brief?.slug ? list.find(x => x.slug === c.brief.slug) : null)
        state = { ...state, ...(s ? pick(s, { aspect: want.aspect }) : { ...AUTO, aspect }), duration, ready: true }
        emit()
        if (!c.brief || forced) save()
      }, () => {
        started = false
      })
    },
    setStyle(s) {
      state = { ...state, ...pick(s) }
      emit()
      save()
    },
    /** 不指定风格，交给导演按内容推荐 */
    auto() {
      state = { ...state, ...AUTO }
      emit()
      save()
    },
    /** 换成指定的风格（按 slug）：还在读取时记下，读完直接用它 */
    prefer(slug) {
      if (!state.ready) {
        preferred = slug
        return
      }
      loadStyles().then(r => {
        const s = allStyles(r).find(x => x.slug === slug)
        if (s) st.setStyle(s)
      }, () => {})
    },
    set(patch) {
      state = { ...state, ...patch }
      emit()
      save()
    },
    /** 风格目录刷新后，同步更新已选风格的画幅、封面和名称 */
    syncStyles(r) {
      if (!state.ready || !state.slug) return
      const s = allStyles(r).find(x => x.slug === state.slug)
      if (!s) return
      const next = pick(s)
      if (next.name === state.name && next.cover === state.cover && next.aspect === state.aspect
        && next.aspects.length === state.aspects.length && next.aspects.every((a, i) => a === state.aspects[i])) return
      state = { ...state, ...next }
      emit()
    },
    /** 切回别的模式：这个会话不再带开局条件 */
    clear() {
      clearTimeout(timer)
      if (!started && !state.ready) return
      started = false
      state = { ...state, ready: false }
      api('composer', { sessionId, brief: null }).catch(() => {})
    },
  }
  stores.set(sessionId, st)
  return st
}

function useComposer(sessionId) {
  const st = storeFor(sessionId)
  return [React.useSyncExternalStore(st.subscribe, st.get), st]
}

/** 宿主给的会话情况：选的是哪个模式、会话还是不是空白的 */
function useActive(props) {
  const facts = props.useLvSession(f => f)
  return facts.preset === LOVIDEO_PRESET && facts.blank
}

/* ---------- 弹出层：工具栏在一个会裁切的容器里，弹出层画在全局浮层上，按按钮的位置摆 ---------- */

let pop = null
const popSubs = new Set()
const setPop = p => {
  pop = p
  for (const fn of popSubs) fn()
}
const popSubscribe = fn => {
  popSubs.add(fn)
  return () => popSubs.delete(fn)
}

function usePop(id) {
  const anchor = React.useRef(null)
  const open = React.useSyncExternalStore(popSubscribe, () => pop?.id === id)
  const toggle = render => (open ? setPop(null) : setPop({ id, anchor, render }))
  return { anchor, open, toggle }
}

/** 挂在 shell.overlay 上：一次只开一个弹出层；点外面、按 Esc、窗口大小变了就关 */
export function ComposerPopover() {
  const p = React.useSyncExternalStore(popSubscribe, () => pop)
  const box = React.useRef(null)
  const [, force] = React.useReducer(n => n + 1, 0)
  React.useEffect(() => {
    if (!p) return undefined
    const away = e => {
      if (box.current?.contains(e.target) || p.anchor.current?.contains(e.target)) return
      setPop(null)
    }
    const key = e => {
      if (e.key === 'Escape') setPop(null)
    }
    const move = () => force()
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', key)
    window.addEventListener('resize', move)
    document.addEventListener('scroll', move, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key)
      window.removeEventListener('resize', move)
      document.removeEventListener('scroll', move, true)
    }
  }, [p])
  // 按弹出层实际的宽度摆位置，靠右的按钮弹出来也不会超出窗口
  const [w, setW] = React.useState(0)
  React.useLayoutEffect(() => {
    if (box.current && box.current.offsetWidth !== w) setW(box.current.offsetWidth)
  })
  if (!p || !p.anchor.current) return null
  const r = p.anchor.current.getBoundingClientRect()
  const below = window.innerHeight - r.bottom > 260
  const style = { position: 'fixed', left: Math.max(12, Math.min(r.left, window.innerWidth - 12 - (w || p.width || 320))), zIndex: 1000 }
  if (below) style.top = r.bottom + 10
  else style.bottom = window.innerHeight - r.top + 10
  return (
    <div className="lv">
      <Styles />
      <div ref={box} className="lv-pop" style={style}>{p.render()}</div>
    </div>
  )
}

/* ---------- 风格选项：封面 + 名字 + 画幅；弹出层里改画幅，换风格去下面挑 ---------- */

export function StyleChip(props) {
  const t = useT()
  const active = useActive(props)
  useStyles(active)
  const sessionId = props.lvSessionId
  const [c, st] = useComposer(sessionId)
  const { anchor, open, toggle } = usePop(`style:${sessionId}`)
  const facts = props.useLvSession(f => f)
  React.useEffect(() => {
    if (active) {
      // 从管理页带着风格开的会话：输入框换成那个风格
      const slug = takeStylePick()
      if (slug) st.prefer(slug)
      st.start()
    }
    // 在空白会话里切回别的模式：这个会话不再带开局条件
    else if (facts.blank && facts.preset && facts.preset !== LOVIDEO_PRESET) st.clear()
  }, [active, facts.blank, facts.preset, st])
  // 风格墙放在输入框下面的那一栏里。宿主在空白首页（输入框是 hero 形态）不渲染输入框下方的展位
  // conversation.composer.dock，首页也没有别的能放一整面风格墙的展位，所以画到那一栏的容器里去。
  // 那一栏用宿主源码里写明的 data-composer-dock 标记找（不认会随版本变的类名）；找不到就不画风格墙，输入框照常可用
  const [dock, setDock] = React.useState(null)
  React.useEffect(() => {
    if (!active || !c.ready) return
    let el = anchor.current
    while (el && !el.querySelector?.('[data-composer-dock]')) el = el.parentElement
    setDock(el?.querySelector('[data-composer-dock]') || null)
  }, [active, c.ready, anchor])
  // 切模式时输入框要从中间移到顶部（或移回去）：不硬跳，用动画滑过去。
  // 输入框所在的那一格同样用宿主写明的 data-composer-seat 标记找；找不到就不播动画，别的照常
  const probe = React.useRef(null)
  const last = React.useRef({ docked: null, top: null })
  const docked = Boolean(active && c.ready && dock)
  React.useLayoutEffect(() => {
    const seat = probe.current?.closest('[data-composer-seat]')
    if (!seat) return
    const top = seat.getBoundingClientRect().top
    const prev = last.current
    last.current = { docked, top }
    if (prev.docked === null || prev.docked === docked || Math.abs(prev.top - top) < 4) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    seat.animate?.([{ transform: `translateY(${prev.top - top}px)` }, { transform: 'translateY(0)' }], { duration: 360, easing: 'cubic-bezier(.16,1,.3,1)' })
  })
  if (!active || !c.ready) return <span ref={probe} hidden />
  const panel = () => <AspectPanel sessionId={sessionId} />
  return (
    <span ref={probe} className="lv">
      <Styles />
      {dock && portal ? portal(<Library {...props} />, dock) : null}
      <button ref={anchor} type="button" className={`lvc-chip lvc-style ${open ? 'on' : ''}`} aria-haspopup="dialog" aria-expanded={open}
        title={t('composer.styleTitle')} onClick={() => toggle(panel)}>
        {c.cover ? <img src={c.cover} alt="" /> : c.slug ? <i className="lvc-ph" /> : <Sparkle />}
        <span className="lvc-name">{c.slug ? c.name : t('composer.auto')}</span>
        <span className="lvc-dot">·</span>
        <span className="lvc-mono lvc-asp">{c.aspect}</span>
        <Chevron />
      </button>
    </span>
  )
}

function AspectPanel({ sessionId }) {
  const t = useT()
  const [c, st] = useComposer(sessionId)
  // 鼠标或键盘移到哪个画幅上：下面那一行跟着写它适合的平台
  const [pointed, setPointed] = React.useState(null)
  // 「导演推荐」时，一个风格都做不了的画幅不能选（选了导演也推荐不出风格）；风格列表读不到就都放开
  const styles = useStyles(true)
  const all = styles && !styles.offline ? allStyles(styles) : null
  const can = a => (c.slug ? c.aspects.includes(a) : !all || all.some(s => (s.aspects?.length ? s.aspects : ['16:9']).includes(a)))
  const shown = pointed || c.aspect
  return (
    <div className="lvc-panel" style={{ width: 440 }}>
      <div className="lvc-h">{t('composer.aspect')}</div>
      <div className="lvc-seg">
        {ASPECT_ORDER.map(a => {
          const ok = can(a)
          const [w, h] = ASPECT_SHAPE[a]
          return (
            // 做不了的画幅不用 disabled：那样收不到鼠标事件，没法在下面写原因
            <button key={a} type="button" className={`${c.aspect === a ? 'on' : ''} ${ok ? '' : 'off'}`} aria-disabled={!ok}
              onClick={() => ok && st.set({ aspect: a })}
              onMouseEnter={() => setPointed(a)} onMouseLeave={() => setPointed(null)} onFocus={() => setPointed(a)} onBlur={() => setPointed(null)}>
              <span className="lvc-shape" style={{ width: w, height: h }} />{a} {a === '16:9' ? t('composer.landscape') : t('composer.portrait')}
            </button>
          )
        })}
      </div>
      <div className="lvc-fit">
        {can(shown) ? (
          <>
            <span>{t('composer.fits')}</span>
            {aspectPlatforms(shown, lang()).map(p => (
              <span key={p.id} className="lvc-plat">
                <span className="lvc-pi" style={{ background: p.color }} aria-hidden="true"><i style={{ WebkitMaskImage: p.mask, maskImage: p.mask }} /></span>
                {t(p.name)}
              </span>
            ))}
          </>
        ) : c.slug ? t('composer.cantStyle', { name: c.name, aspect: shown }) : t('composer.cantAny', { aspect: shown })}
      </div>
      <button type="button" className="lvc-link" onClick={() => {
        setPop(null)
        showTab(sessionId, 'all')
      }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
        {c.slug ? t('composer.changeStyle') : t('composer.pickStyle')}
      </button>
      {c.slug ? (
        <button type="button" className="lvc-link" onClick={() => {
          setPop(null)
          st.auto()
        }}><Sparkle />{t('composer.clearStyle')}</button>
      ) : null}
    </div>
  )
}

/* ---------- 片长：10 秒到 5 分钟，拖动或直接输入秒数；按钮宽度固定，拖的时候工具栏不挪位 ---------- */

export function DurationChip(props) {
  const t = useT()
  const active = useActive(props)
  const sessionId = props.lvSessionId
  const [c] = useComposer(sessionId)
  const { anchor, open, toggle } = usePop(`dur:${sessionId}`)
  if (!active || !c.ready) return null
  return (
    <span className="lv">
      <Styles />
      <button ref={anchor} type="button" className={`lvc-chip lvc-dur ${open ? 'on' : ''}`} aria-haspopup="dialog" aria-expanded={open}
        title={t('composer.duration')} onClick={() => toggle(() => <DurationPanel sessionId={sessionId} />)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
        <span className="lvc-mono lvc-durv">{durLabel(c.duration)}</span>
      </button>
    </span>
  )
}

function DurationPanel({ sessionId }) {
  const t = useT()
  const [c, st] = useComposer(sessionId)
  const [text, setText] = React.useState(String(c.duration))
  const [bad, setBad] = React.useState(false)
  // 拖动条或外面改了片长时，输入框跟着变（自己正在输入时不打断）
  const typing = React.useRef(false)
  React.useEffect(() => {
    if (!typing.current) setText(String(c.duration))
  }, [c.duration])
  const pct = (c.duration - MIN) / (MAX - MIN)
  return (
    <div className="lvc-panel lvc-durpanel">
      <div className="lvc-dhead">
        <b className="lvc-mono">{t('composer.about', { value: durLabel(c.duration) })}</b>
        <label className="lvc-custom">{t('composer.custom')}
          <input className={`lvc-mono ${bad ? 'bad' : ''}`} inputMode="numeric" maxLength={3} value={text} aria-label={t('composer.secondsAria')}
            onFocus={() => { typing.current = true }}
            onChange={e => {
              const raw = e.target.value.replace(/\D/g, '')
              setText(raw)
              const n = Number(raw)
              const ok = n >= MIN && n <= MAX
              setBad(Boolean(raw) && !ok)
              if (ok) st.set({ duration: n })
            }}
            onBlur={() => {
              typing.current = false
              setBad(false)
              setText(String(c.duration))
            }} />
          {t('composer.secondsUnit')}</label>
      </div>
      <div className="lvc-rng">
        <div className="lvc-tr" />
        <div className="lvc-fill" style={{ width: `calc((100% - 18px) * ${pct})` }} />
        <div className="lvc-knob" style={{ left: `calc(9px + (100% - 18px) * ${pct})` }} />
        <input type="range" min={MIN} max={MAX} step={10} value={Math.round(c.duration / 10) * 10} aria-label={t('composer.duration')} aria-valuetext={durLabel(c.duration)}
          onChange={e => st.set({ duration: Number(e.target.value) })} />
      </div>
      <div className="lvc-ticks lvc-mono">
        {TICKS.map(v => <span key={v} className={Math.abs(v - c.duration) < 5 ? 'on' : ''} style={{ left: `${((v - MIN) / (MAX - MIN)) * 100}%` }}>{v}</span>)}
      </div>
      <p className="lv-subtle">{t('composer.durationHint', { min: MIN, max: MAX })}</p>
    </div>
  )
}

/** 「导演推荐」的小图标 */
function Sparkle() {
  return <svg className="lvc-spark" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.6L19.5 10.5 13.9 12.4 12 18l-1.9-5.6L4.5 10.5l5.6-1.9z" /><path d="M19 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" /></svg>
}

function Chevron() {
  return <svg className="lvc-cv" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
}

/* ---------- 输入框下面：我的作品、我的收藏、官方风格 ---------- */

const tabSubs = new Map()
function showTab(sessionId, tab) {
  tabSubs.get(sessionId)?.(tab)
}

export function Library(props) {
  const t = useT()
  const active = useActive(props)
  const sessionId = props.lvSessionId
  const [c, st] = useComposer(sessionId)
  const [tab, setTab] = React.useState('all')
  const [q, setQ] = React.useState('')
  const [count, setCount] = React.useState(BATCH)
  const root = React.useRef(null)
  const scroller = React.useRef(null)
  const end = React.useRef(null)
  const styles = useStyles(active)
  const favs = useFavorites()
  const [worksData] = useLive(active ? 'works' : null, () => true)
  React.useEffect(() => {
    tabSubs.set(sessionId, t => {
      setTab(t)
      setCount(BATCH)
      scroller.current?.scrollTo({ top: 0 })
    })
    return () => tabSubs.delete(sessionId)
  }, [sessionId])
  // 风格墙铺满首页剩下的高度：首页是上下居中的，墙把空白占满，输入框就贴到顶部。
  // 只量风格墙自己（离窗口底部还有多远），不读宿主的页面结构：墙变高后整块会往上挪，所以量几轮直到不再变。
  // 高度固定下来（不跟着内容多少变），读完风格、换标签时页面都不会再动；窗口变了重新算
  const visible = active && c.ready
  React.useLayoutEffect(() => {
    const el = scroller.current
    if (!visible || !el) return undefined
    const fit = () => {
      for (let i = 0; i < 4; i++) {
        const free = window.innerHeight - el.getBoundingClientRect().bottom - 20
        const next = Math.max(240, Math.round(el.offsetHeight + free))
        if (Math.abs(next - el.offsetHeight) <= 1) break
        el.style.setProperty('--lvc-h', `${next}px`)
      }
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [visible])
  const hit = text => !q.trim() || text.toLowerCase().includes(q.trim().toLowerCase())
  const platform = styles?.platform || []
  const mine = (styles?.mine || []).filter(s => !s.draft)
  const favList = [...mine, ...(favs || []).map(slug => platform.find(s => s.slug === slug)).filter(Boolean)]
  const works = (worksData?.works || [])
  const list = tab === 'works' ? works.filter(w => hit(`${w.title}${w.style?.name || ''}`))
    : tab === 'favs' ? favList.filter(s => hit(`${s.name}${s.use || ''}`))
      : platform.filter(s => hit(`${s.name}${s.use || ''}${s.description || ''}`))
  const shown = list.slice(0, count)
  const more = shown.length < list.length
  // 和管理页一样分批显示：快滚到底就多显示一批
  React.useEffect(() => {
    const el = end.current
    if (!el || !more) return undefined
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) setCount(n => n + BATCH)
    }, { root: scroller.current, rootMargin: '0px 0px 400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, count, tab])
  if (!active || !c.ready) return null
  const go = t => {
    setTab(t)
    setCount(BATCH)
    scroller.current?.scrollTo({ top: 0 })
  }
  const pickWork = w => {
    props.inputActions?.setDraft(t('prompt.continueWork', { title: w.title, id: w.id }))
    const s = allStyles(styles).find(x => x.slug === w.style?.slug)
    if (s) st.setStyle(s)
  }
  return (
    <div ref={root} className="lv lvc-lib">
      <Styles />
      <div className="lvc-lhead">
        {[['works', t('lib.works'), works.length], ['favs', t('lib.favs'), favList.length], ['all', t('lib.all'), platform.length]].map(([k, label, n]) => (
          <button key={k} type="button" className={`lvc-tab ${tab === k ? 'on' : ''}`} onClick={() => go(k)}>{label}<small>{n}</small></button>
        ))}
        <span className="lv-grow" />
        <input className="lv-input lvc-search" placeholder={tab === 'works' ? t('lib.searchWorks') : t('lib.searchStyles')} value={q} onChange={e => {
          setQ(e.target.value)
          setCount(BATCH)
        }} />
      </div>
      <div ref={scroller} className="lvc-scroll">
      {!styles ? <div className="lv-subtle lv-shimmer">{t('common.loading')}</div> : (
        <div className="lv-grid lvc-grid">
          {tab === 'works'
            ? shown.map(w => <WorkTile key={w.id} w={w} onSelect={() => pickWork(w)} />)
            : shown.map(s => <StyleTile key={s.slug} s={s} selected={c.slug === s.slug} onSelect={() => st.setStyle(s)} />)}
          {tab === 'favs' && !q ? (
            <div role="button" tabIndex={0} className="lv-tile" onClick={() => openManager('mine')} onKeyDown={e => e.key === 'Enter' && openManager('mine')}>
              <div className="lv-media lvc-new">{t('lib.newStyle')}<br /><span className="lv-subtle">{t('lib.newStyleDesc')}</span></div>
              <div className="lv-tile-title">{t('lib.newStyleTitle')}</div>
              <div className="lv-subtle">{t('lib.newStyleWhere')}</div>
            </div>
          ) : null}
          {!list.length && !(tab === 'favs' && !q) ? <div className="lv-subtle lvc-empty">{tab === 'works' ? (q ? t('lib.noWorksFound') : t('lib.noWorks')) : t('lib.noStyles')}</div> : null}
        </div>
      )}
      {more ? <div ref={end} style={{ height: 1 }} aria-hidden="true" /> : null}
      <div className="lv-subtle lvc-foot">
        <div>{tab === 'works' ? t('lib.footWorks') : tab === 'favs' ? t('lib.footFavs') : t('lib.footAll')}</div>
        {tab === 'all' ? <div className="lv-foot-more"><MoreStylesOnWeb /></div> : null}
      </div>
      </div>
    </div>
  )
}

function WorkTile({ w, onSelect }) {
  const t = useT()
  return (
    <div role="button" tabIndex={0} className="lv-tile" onClick={onSelect} onKeyDown={e => e.key === 'Enter' && onSelect()}>
      <div className="lv-media">
        {w.poster ? <img src={fileUrl(w.poster)} alt="" loading="lazy" /> : null}
        {w.duration ? <span className="lv-chip r bl lv-mono">{fmtSec(w.duration)}</span> : null}
      </div>
      <div className="lv-tile-title lv-truncate">{w.title}</div>
      <div className="lv-subtle lv-truncate">{w.status === 'failed' ? <span className="lv-err">{t('lib.unfinished')}</span> : null}{w.style?.name}</div>
    </div>
  )
}
