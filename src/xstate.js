/*!
 * xstate.js 2.2.0: website analytics for xstate (https://xstate.com).
 * MIT License. Source: https://github.com/xstate-app/analytics
 */

// How a site uses it:
//
//   <script>window.xstate=window.xstate||function(){(xstate.q=xstate.q||[]).push(arguments)};xstate('init','pk_live_…')</script>
//   <script async src="https://api.xstate.com/js/xstate.js"></script>
//
// The first line queues calls until this file loads; this file then replays them. See README.md for the full API.
//
// Written as plain ES5 (var, function) so it runs in every browser that still visits websites, without a build step
// changing what it does. The build only minifies it.

(function (window, document) {
  // Load once, even if a page includes the script twice.
  if (window.__xstate) return
  window.__xstate = 1

  var VERSION = '2.2.0'

  // Events go back to wherever this script was loaded from, so a local API gets local events. The fallback is only
  // used when the browser can't say which script is running. The xstate API serves this file with the fallback set
  // to its own address.
  var scriptSrc = document.currentScript && document.currentScript.src
  var COLLECT_URL = (scriptSrc ? new URL(scriptSrc).origin : 'https://api.xstate.com') + '/v1/collect'

  // Storage keys. Both live in a first-party cookie on the site's top domain and in localStorage.
  var VISITOR_KEY = 'xstate_aid' // a random visitor id, "vis_" + 24 hex characters
  var VISIT_KEY = 'xstate_sid' // the current visit: {id, t: last activity time, k: what it came from}

  var IDLE_MS = 30 * 60 * 1000 // a visit ends after 30 minutes without activity
  var UTM_TAGS = ['source', 'medium', 'campaign', 'term', 'content']
  var AD_CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'msclkid', 'fbclid', 'ttclid', 'li_fat_id', 'twclid']

  var publishableKey = null
  var disabled = false // true when the browser asks not to be tracked, or the page is driven by automation
  var emailClickId = null // from ?xs_c= on a page opened from a tracked email link
  var autocapture = true // outbound link clicks
  var useCookie = true
  var cookieDomain = null // worked out on first use
  var queue = []
  var flushTimer = null
  var lastUrl = null
  var pageView = null // the page being looked at: {url, ms, shown, scroll, sentMs, sentScroll}
  var memory = {} // stands in for localStorage when the browser blocks it

  // ---- Storage ----------------------------------------------------------------------------------------------------

  // localStorage, or memory when it's blocked. store(k) reads; store(k, v) writes; store(k, null) removes.
  function store(key, value) {
    var writing = arguments.length > 1
    try {
      if (!writing) return localStorage.getItem(key)
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    } catch (e) {
      if (!writing) return memory[key] || null
      memory[key] = value
    }
  }

  // The site's top domain: the shortest domain the browser lets the page set a cookie on (acme.com for
  // www.acme.com; browsers refuse public suffixes such as .com or .co.uk). Found by setting a throwaway cookie on
  // each candidate, longest suffix first, and removing it again. '' (a host-only cookie) on localhost and IP addresses.
  function topDomain() {
    if (cookieDomain !== null) return cookieDomain
    cookieDomain = ''
    try {
      var hostname = location.hostname
      var parts = hostname.split('.')
      if (parts.length < 2 || /^[0-9.]+$/.test(hostname) || hostname.indexOf(':') >= 0) return cookieDomain
      for (var i = parts.length - 2; i >= 0; i--) {
        var candidate = parts.slice(i).join('.')
        var probe = 'xstate_t=' + randomId('')
        document.cookie = probe + ';domain=' + candidate + ';path=/;SameSite=Lax'
        if (document.cookie.indexOf(probe) >= 0) {
          document.cookie = 'xstate_t=;domain=' + candidate + ';path=/;max-age=0'
          cookieDomain = candidate
          break
        }
      }
    } catch (e) {}
    return cookieDomain
  }

  // A first-party cookie on the top domain, kept for a year. cookie(k) reads; cookie(k, v) writes; cookie(k, null)
  // removes.
  function cookie(key, value) {
    try {
      if (arguments.length < 2) {
        var match = document.cookie.match(new RegExp('(?:^|; )' + key + '=([^;]*)'))
        return match ? decodeURIComponent(match[1]) : null
      }
      var domain = topDomain()
      document.cookie =
        key + '=' + (value === null ? '' : encodeURIComponent(value)) +
        ';path=/;SameSite=Lax;max-age=' + (value === null ? 0 : 31536000) +
        (domain ? ';domain=' + domain : '') +
        (location.protocol === 'https:' ? ';Secure' : '')
    } catch (e) {
      return null
    }
  }

  // The cookie first, then localStorage. An id found only in localStorage (visitors from before 2.1.0, or
  // cookie: false before) moves into the cookie. With cookie: false only localStorage is used.
  function persisted(key, value) {
    if (arguments.length < 2) {
      var fromCookie = useCookie ? cookie(key) : null
      if (fromCookie) return fromCookie
      var fromStorage = store(key)
      if (fromStorage && useCookie) cookie(key, fromStorage)
      return fromStorage
    }
    if (useCookie) cookie(key, value)
    store(key, value)
  }

  // ---- Ids --------------------------------------------------------------------------------------------------------

  // prefix + 24 random hex characters.
  function randomId(prefix) {
    var bytes = new Uint8Array(12)
    if ((window.crypto || {}).getRandomValues) crypto.getRandomValues(bytes)
    else bytes.forEach(function (_, i) { bytes[i] = Math.random() * 256 })
    return prefix + Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2) }).join('')
  }

  function visitorId() {
    var id = persisted(VISITOR_KEY)
    if (!id) {
      id = randomId('vis_')
      persisted(VISITOR_KEY, id)
    }
    return id
  }

  // ---- Where the visitor came from --------------------------------------------------------------------------------

  // A URL's hostname without "www.", or '' if it isn't a URL.
  function hostOf(url) {
    try {
      return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
    } catch (e) {
      return ''
    }
  }

  // The same site: equal, or one is a subdomain of the other.
  function sameSite(a, b) {
    return a === b || a.slice(-b.length - 1) === '.' + b || b.slice(-a.length - 1) === '.' + a
  }

  // Read on the first page of each page load: UTM tags, the first ad click id, the referrer (unless it's this same
  // site) and whether the page came from a tracked email. `key` says what started the visit; arriving from something
  // different starts a new visit.
  function attribution() {
    var params
    var campaign = {}
    var hasCampaign = false
    var clickId = null
    var referrer = document.referrer || ''
    var referrerHost = hostOf(referrer)
    var key = ''
    try {
      params = new URL(location.href).searchParams
    } catch (e) {
      params = null
    }
    if (params) {
      UTM_TAGS.forEach(function (tag) {
        var value = params.get('utm_' + tag)
        if (value) {
          campaign[tag === 'campaign' ? 'name' : tag] = value.slice(0, 200)
          hasCampaign = true
        }
      })
      for (var i = 0; i < AD_CLICK_IDS.length; i++) {
        var value = params.get(AD_CLICK_IDS[i])
        if (value) {
          clickId = { kind: AD_CLICK_IDS[i], value: value.slice(0, 500) }
          break
        }
      }
    }
    if (referrerHost && sameSite(referrerHost, hostOf(location.href))) referrer = ''
    if (hasCampaign) key = 'utm:' + [campaign.source, campaign.medium, campaign.name].join('|')
    else if (clickId) key = 'click:' + clickId.kind
    else if (emailClickId) key = 'email'
    else if (referrer) key = 'ref:' + hostOf(referrer)
    return { campaign: hasCampaign ? campaign : null, clickId: clickId, referrer: referrer || null, email: !!emailClickId, key: key }
  }

  // A page opened from a tracked email link carries ?xs_c=<click id>. Take it out of the address bar before the first
  // page view (so it isn't recorded, shared or bookmarked) and keep it to send in an identify. The xstate API checks
  // its signature and ties this visitor to the person the email went to.
  function takeEmailClick() {
    try {
      var match = /[?&]xs_c=([^&#]*)/.exec(location.search)
      if (!match) return
      emailClickId = decodeURIComponent(match[1]).slice(0, 100) || null
      var search = location.search.replace(/([?&])xs_c=[^&]*&?/, '$1').replace(/[?&]$/, '')
      history.replaceState(history.state, '', location.pathname + search + location.hash)
    } catch (e) {}
  }

  // ---- Visits -----------------------------------------------------------------------------------------------------

  // The current visit, extended to now. A new one starts after 30 idle minutes, or when the visitor arrives from a
  // different campaign or site.
  function visit(attr) {
    var saved = null
    var now = Date.now()
    try {
      saved = JSON.parse(persisted(VISIT_KEY) || 'null')
    } catch (e) {}
    var start = !saved || !saved.id || now - saved.t > IDLE_MS || !!(attr && attr.key && attr.key !== saved.k)
    if (start) saved = { id: randomId('ses_'), k: attr ? attr.key : '' }
    saved.t = now
    persisted(VISIT_KEY, JSON.stringify(saved))
    return { id: saved.id, start: start }
  }

  // Sent with every event: screen and window size, language, time zone and the visit. The first event of a visit
  // also carries where it came from.
  function context(attr) {
    var ctx = {
      library: { name: 'xstate.js', version: VERSION },
      screen: window.screen ? screen.width + 'x' + screen.height : undefined,
      viewport: window.innerWidth + 'x' + window.innerHeight,
      locale: navigator.language,
    }
    try {
      ctx.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    } catch (e) {}
    var current = visit(attr)
    ctx.session = { id: current.id, start: current.start }
    if (current.start && attr) {
      if (attr.campaign) ctx.campaign = attr.campaign
      if (attr.clickId) ctx.clickId = attr.clickId
      if (attr.referrer) ctx.referrer = attr.referrer
      if (attr.email) ctx.emailClick = true
    }
    return ctx
  }

  // ---- Sending ----------------------------------------------------------------------------------------------------

  // Events wait a moment and go in batches of up to 50, as text/plain (no CORS preflight) with keepalive so they
  // survive leaving the page. Nothing is sent before init gives a key.
  function flush() {
    flushTimer = null
    if (!publishableKey || !queue.length) return
    var events = queue.splice(0, 50)
    try {
      fetch(COLLECT_URL, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ key: publishableKey, anonymousId: visitorId(), events: events }),
      }).catch(function () {})
    } catch (e) {}
    if (queue.length) flush()
  }

  function send(event, attr) {
    if (disabled) return
    event.timestamp = new Date().toISOString()
    event.context = context(attr)
    queue.push(event)
    if (!flushTimer) flushTimer = setTimeout(flush, 300)
  }

  // ---- Page views -------------------------------------------------------------------------------------------------

  // How far down the page the visitor has scrolled, 0–100.
  function scrollDepth() {
    var root = document.documentElement
    var body = document.body
    var max = Math.max(root.scrollHeight, body ? body.scrollHeight : 0) - window.innerHeight
    return max <= 0 ? 100 : Math.min(100, Math.round(((window.scrollY || root.scrollTop || 0) / max) * 100))
  }

  // On leaving a page (another route, or the tab hidden): time spent on it while visible and how far it was scrolled.
  // Sent again only if either changed, and only after at least a second.
  function leavePage() {
    if (!pageView) return
    if (pageView.shown) {
      pageView.ms += Date.now() - pageView.shown
      pageView.shown = null
    }
    if (pageView.ms >= 1000 && (pageView.ms !== pageView.sentMs || pageView.scroll !== pageView.sentScroll)) {
      pageView.sentMs = pageView.ms
      pageView.sentScroll = pageView.scroll
      send({ type: 'page_leave', url: pageView.url, properties: { duration_ms: pageView.ms, scroll_depth: pageView.scroll } })
    }
  }

  // A page view, once per address.
  function viewPage() {
    var url = location.href
    if (url === lastUrl) return
    var first = lastUrl === null
    leavePage()
    lastUrl = url
    pageView = { url: url, ms: 0, shown: document.visibilityState === 'hidden' ? null : Date.now(), scroll: scrollDepth() }
    var properties = { path: location.pathname, title: document.title }
    if (location.search) properties.search = location.search
    if (location.hash) properties.hash = location.hash
    var attr = first ? attribution() : null
    if (attr && attr.referrer) properties.referrer = attr.referrer
    send({ type: 'page', url: url, properties: properties }, attr)
  }

  // A click on a link to another site, as "$outbound_click". autocapture: false turns this off.
  function outboundClick(event) {
    if (!autocapture) return
    var target = event.target
    var link = target && target.closest ? target.closest('a[href]') : null
    if (!link || !/^https?:/i.test(link.href)) return
    var linkHost = hostOf(link.href)
    if (!linkHost || sameSite(linkHost, hostOf(location.href))) return
    send({ type: 'track', event: '$outbound_click', url: location.href, properties: { href: link.href.slice(0, 500), domain: linkHost } })
    flush()
  }

  // ---- Public API -------------------------------------------------------------------------------------------------

  var api = {
    // xstate('init', key, { autocapture, respectDoNotTrack, cookie })
    init: function (key, options) {
      options = options || {}
      publishableKey = key
      autocapture = options.autocapture !== false
      useCookie = options.cookie !== false
      var nav = navigator
      // Nothing is sent when the page is driven by automation, or when the browser asks not to be tracked (Global
      // Privacy Control or Do Not Track) unless the site sets respectDoNotTrack: false.
      if (nav.webdriver || (options.respectDoNotTrack !== false && (nav.globalPrivacyControl || nav.doNotTrack === '1' || window.doNotTrack === '1'))) disabled = true
      takeEmailClick()
      viewPage()
      if (emailClickId) send({ type: 'identify', url: location.href, traits: {}, emailClick: emailClickId })

      // Single-page apps: a page view on every route change.
      var pushState = history.pushState
      var replaceState = history.replaceState
      history.pushState = function () {
        pushState.apply(this, arguments)
        setTimeout(viewPage, 0)
      }
      history.replaceState = function () {
        replaceState.apply(this, arguments)
        setTimeout(viewPage, 0)
      }
      window.addEventListener('popstate', viewPage)

      window.addEventListener('scroll', function () {
        if (pageView) {
          var depth = scrollDepth()
          if (depth > pageView.scroll) pageView.scroll = depth
        }
      }, { passive: true })
      document.addEventListener('click', outboundClick, true)
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') {
          leavePage()
          flush()
        } else if (pageView && !pageView.shown) pageView.shown = Date.now()
      })
      window.addEventListener('pagehide', function () {
        leavePage()
        flush()
      })
    },

    // xstate('identify', userId, { email, name, … }, userHash): a signed-in user (userHash from your server).
    // xstate('identify', null, { email }): a lead from a form.
    identify: function (userId, traits, userHash) {
      var event = { type: 'identify', url: location.href, traits: traits || {} }
      if (userId) {
        event.userId = String(userId)
        if (userHash) event.userHash = userHash
      }
      send(event)
    },

    // xstate('track', 'viewed_pricing', { plan: 'pro' })
    track: function (name, properties) {
      send({ type: 'track', event: String(name), url: location.href, properties: properties || {} })
    },

    // xstate('page'): a page view now, even if the address hasn't changed.
    page: function () {
      lastUrl = null
      viewPage()
    },

    // xstate('reset'): on sign-out, forget this visitor; the next event starts a new anonymous one.
    reset: function () {
      leavePage()
      flush()
      persisted(VISITOR_KEY, null)
      persisted(VISIT_KEY, null)
      memory = {}
    },
  }

  // Replace the queueing stub with the real thing, then run the calls made before this file loaded.
  var pending = (window.xstate && window.xstate.q) || []
  window.xstate = function (method) {
    var fn = api[method]
    if (fn) fn.apply(null, Array.prototype.slice.call(arguments, 1))
  }
  for (var i = 0; i < pending.length; i++) window.xstate.apply(null, pending[i])
})(window, document)
