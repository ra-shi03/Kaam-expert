/**
 * Runtime UI translation (English is the default / source language).
 *
 * Uses the Google Cloud Translation API (v2) with VITE_GOOGLE_MAPS_API_KEY — the "Cloud Translation API"
 * must be enabled for that key's Google Cloud project, and the key's API restrictions must allow it.
 * Translations are cached in localStorage so each string is only translated once per language.
 *
 * Mark anything that must never be translated with translate="no" or className="notranslate".
 */

export const LANGUAGES = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'mr', label: 'Marathi', native: 'मराठी' },
  { code: 'gu', label: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'bn', label: 'Bengali', native: 'বাংলা' },
  { code: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { code: 'te', label: 'Telugu', native: 'తెలుగు' },
  { code: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'Malayalam', native: 'മലയാളം' },
  { code: 'pa', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'or', label: 'Odia', native: 'ଓଡ଼ିଆ' },
  { code: 'ur', label: 'Urdu', native: 'اردو' },
]

const DEFAULT_LANG = 'en'
const LANG_KEY = 'kx-lang'
const CACHE_PREFIX = 'kx-tr-'
const CACHE_MAX = 6000
const API_URL = 'https://translation.googleapis.com/language/translate/v2'
const BATCH_SIZE = 100
const ATTRS = ['placeholder', 'title', 'aria-label']
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'SVG', 'IFRAME'])
const HAS_LETTER = /\p{L}/u

const listeners = new Set()
const state = { lang: readLang(), loading: false, error: '' }
let snapshot = { ...state }

// original English text per node / attribute, plus what we last wrote
const textMeta = new WeakMap() // Text -> { orig, applied }
const attrMeta = new WeakMap() // Element -> { [attr]: { orig, applied } }
const tracked = new Set() // nodes/elements we have translated (to restore on switch back to English)
const caches = {}
let observer = null
let timer = null
let applying = false
let runId = 0

function readLang() {
  try {
    const v = localStorage.getItem(LANG_KEY)
    return LANGUAGES.some((l) => l.code === v) ? v : DEFAULT_LANG
  } catch {
    return DEFAULT_LANG
  }
}

function emit() {
  snapshot = { ...state }
  listeners.forEach((fn) => fn())
}

export const languageStore = {
  subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  getSnapshot: () => snapshot,
}

function cacheFor(lang) {
  if (!caches[lang]) {
    try {
      caches[lang] = JSON.parse(localStorage.getItem(CACHE_PREFIX + lang) || '{}')
    } catch {
      caches[lang] = {}
    }
  }
  return caches[lang]
}

function saveCache(lang) {
  const c = caches[lang]
  if (!c) return
  const keys = Object.keys(c)
  if (keys.length > CACHE_MAX) keys.slice(0, keys.length - CACHE_MAX).forEach((k) => delete c[k])
  try {
    localStorage.setItem(CACHE_PREFIX + lang, JSON.stringify(c))
  } catch {
    /* storage full — keep the in-memory cache */
  }
}

function excluded(el) {
  if (!el) return true
  if (SKIP_TAGS.has(el.tagName)) return true
  return !!el.closest?.('[translate="no"],.notranslate')
}

function split(raw) {
  const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/)
  return { lead: m[1], core: m[2], trail: m[3] }
}

/** Collects everything translatable under root: [{ kind:'text'|'attr', node, el, attr, orig }] */
function collect(root) {
  const out = []
  const base = root.nodeType === 1 || root.nodeType === 9 ? root : root.parentElement
  if (!base) return out

  if (root.nodeType === 3) {
    visitText(root, out)
    return out
  }
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT)
  let n
  while ((n = walker.nextNode())) visitText(n, out)

  const scope = base.nodeType === 9 ? base.body : base
  if (!scope) return out
  const els = [scope, ...scope.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(','))]
  for (const el of els) {
    if (el.nodeType !== 1 || excluded(el)) continue
    for (const attr of ATTRS) {
      if (!el.hasAttribute(attr)) continue
      const cur = el.getAttribute(attr)
      const meta = attrMeta.get(el)?.[attr]
      const orig = meta && cur === meta.applied ? meta.orig : cur
      if (cur && HAS_LETTER.test(cur)) out.push({ kind: 'attr', el, attr, orig, cur })
    }
  }
  return out
}

function visitText(node, out) {
  if (excluded(node.parentElement)) return
  const cur = node.nodeValue
  if (!cur || !HAS_LETTER.test(cur)) return
  const meta = textMeta.get(node)
  // if React (or anything) changed the text since we wrote it, the new value is the new English original
  const orig = meta && cur === meta.applied ? meta.orig : cur
  out.push({ kind: 'text', node, orig, cur })
}

async function fetchTranslations(strings, lang) {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
  if (!key) throw new Error('Google API key is missing (VITE_GOOGLE_MAPS_API_KEY).')
  const cache = cacheFor(lang)
  for (let i = 0; i < strings.length; i += BATCH_SIZE) {
    const chunk = strings.slice(i, i + BATCH_SIZE)
    const res = await fetch(`${API_URL}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: chunk, source: DEFAULT_LANG, target: lang, format: 'text' }),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok) {
      throw new Error(json?.error?.message || `Translation request failed (${res.status})`)
    }
    json.data.translations.forEach((t, idx) => {
      cache[chunk[idx]] = t.translatedText
    })
  }
  saveCache(lang)
}

async function translateRoot(root) {
  const lang = state.lang
  if (lang === DEFAULT_LANG) return
  const my = ++runId
  const items = collect(root)
  if (!items.length) return

  const cache = cacheFor(lang)
  const missing = [...new Set(items.map((i) => split(i.orig).core).filter((c) => c && cache[c] === undefined))]
  if (missing.length) {
    state.loading = true
    emit()
    try {
      await fetchTranslations(missing, lang)
      state.error = ''
    } catch (e) {
      console.error('[translator]', e)
      state.error = e.message || 'Translation failed'
    } finally {
      state.loading = false
      emit()
    }
  }
  if (my !== runId && state.lang !== lang) return
  if (state.lang !== lang) return

  applying = true
  try {
    for (const it of items) {
      const { lead, core, trail } = split(it.orig)
      const tr = cache[core]
      if (!tr) continue
      const next = lead + tr + trail
      if (it.kind === 'text') {
        if (!it.node.isConnected) continue
        textMeta.set(it.node, { orig: it.orig, applied: next })
        it.node.nodeValue = next
        tracked.add(it.node)
      } else {
        if (!it.el.isConnected) continue
        const m = attrMeta.get(it.el) || {}
        m[it.attr] = { orig: it.orig, applied: next }
        attrMeta.set(it.el, m)
        it.el.setAttribute(it.attr, next)
        tracked.add(it.el)
      }
    }
  } finally {
    // let the mutation records from our own writes flush before listening again
    setTimeout(() => {
      applying = false
    }, 0)
  }
}

function restoreEnglish() {
  applying = true
  for (const n of tracked) {
    if (n.nodeType === 3) {
      const m = textMeta.get(n)
      if (m && n.nodeValue === m.applied) n.nodeValue = m.orig
    } else {
      const m = attrMeta.get(n)
      if (m) {
        for (const attr of Object.keys(m)) {
          if (n.getAttribute(attr) === m[attr].applied) n.setAttribute(attr, m[attr].orig)
        }
      }
    }
  }
  tracked.clear()
  setTimeout(() => {
    applying = false
  }, 0)
}

function schedule(root = document.body) {
  clearTimeout(timer)
  timer = setTimeout(() => translateRoot(root), 150)
}

export function getLanguage() {
  return state.lang
}

export function setLanguage(code) {
  if (!LANGUAGES.some((l) => l.code === code) || code === state.lang) return
  state.lang = code
  state.error = ''
  try {
    localStorage.setItem(LANG_KEY, code)
  } catch {
    /* ignore */
  }
  document.documentElement.lang = code
  document.documentElement.dir = code === 'ur' ? 'rtl' : 'ltr'
  emit()
  if (code === DEFAULT_LANG) {
    restoreEnglish()
  } else {
    translateRoot(document.body)
  }
}

/** Call once at startup. English (default) does nothing until the user picks another language. */
export function initTranslator() {
  if (observer || typeof document === 'undefined') return
  document.documentElement.lang = state.lang
  document.documentElement.dir = state.lang === 'ur' ? 'rtl' : 'ltr'
  observer = new MutationObserver(() => {
    if (applying || state.lang === DEFAULT_LANG) return
    schedule(document.body)
  })
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  })
  if (state.lang !== DEFAULT_LANG) schedule(document.body)
}
