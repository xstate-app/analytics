// Runs the script in a fake browser page (node:vm) and records what it sends.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

export const builds = {
  source: readFileSync(new URL('../src/xstate.js', import.meta.url), 'utf8'),
  minified: readFileSync(new URL('../dist/xstate.min.js', import.meta.url), 'utf8'),
}

/** A cookie jar that behaves like a browser's: refuses cookies on a public suffix or a domain the page isn't on. */
export function cookieJar(suffixes = ['com', 'co.uk', 'io']) {
  const jar = new Map()
  return {
    jar,
    for(pageHost) {
      return {
        get cookie() {
          return [...jar.entries()]
            .filter(([, c]) => pageHost === c.domain || pageHost.endsWith('.' + c.domain))
            .map(([k, c]) => `${k}=${c.value}`)
            .join('; ')
        },
        set cookie(raw) {
          const [pair, ...attrs] = raw.split(';')
          const name = pair.slice(0, pair.indexOf('='))
          const value = pair.slice(pair.indexOf('=') + 1)
          const opts = Object.fromEntries(attrs.map((a) => a.trim().split('=')).map(([k, v]) => [k.toLowerCase(), v ?? '']))
          const domain = opts.domain ?? pageHost
          if (suffixes.includes(domain) || !(pageHost === domain || pageHost.endsWith('.' + domain))) return
          if (opts['max-age'] === '0') jar.delete(name)
          else jar.set(name, { value, domain })
        },
      }
    },
  }
}

/**
 * Runs `code` on a page at `url` and returns what it sent.
 * opts: { options (for init), local (a Map as localStorage), navigator, referrer, src, calls (queued before load) }
 */
export function run(code, url, jar = cookieJar(), opts = {}) {
  const sent = []
  const listeners = {}
  const u = new URL(url)
  const local = opts.local ?? new Map()
  const document = Object.assign(jar.for(u.hostname), {
    currentScript: opts.src === null ? null : { src: opts.src ?? 'https://api.xstate.com/js/xstate.js' },
    referrer: opts.referrer ?? '',
    visibilityState: 'visible',
    title: 'Test',
    documentElement: { scrollHeight: 0, scrollTop: 0 },
    body: { scrollHeight: 0 },
    addEventListener(type, fn) {
      ;(listeners['document:' + type] ??= []).push(fn)
    },
  })
  const window = {
    document,
    location: u,
    navigator: { language: 'en-US', ...opts.navigator },
    screen: { width: 1440, height: 900 },
    innerWidth: 1440,
    innerHeight: 900,
    scrollY: 0,
    history: {
      state: null,
      pushState(_state, _title, path) {
        u.href = new URL(path, u).href
      },
      replaceState(_state, _title, path) {
        u.href = new URL(path, u).href
      },
    },
    addEventListener(type, fn) {
      ;(listeners[type] ??= []).push(fn)
    },
    crypto: { getRandomValues: (a) => globalThis.crypto.getRandomValues(a) },
    localStorage: {
      getItem: (k) => local.get(k) ?? null,
      setItem: (k, v) => void local.set(k, v),
      removeItem: (k) => void local.delete(k),
    },
    fetch: (to, init) => {
      sent.push({ to, ...JSON.parse(init.body) })
      return Promise.resolve()
    },
    setTimeout: (f) => (f(), 0),
    URL,
    Intl,
    Uint8Array,
    JSON,
    Date,
  }
  window.window = window
  window.xstate = (...args) => (window.xstate.q ??= []).push(args)
  for (const call of opts.calls ?? [['init', 'pk_test', opts.options]]) window.xstate(...call)
  vm.runInNewContext(code, window)
  const events = () => sent.flatMap((b) => b.events)
  return { sent, events, local, window, listeners, xstate: (...a) => window.xstate(...a) }
}
