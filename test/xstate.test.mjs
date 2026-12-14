import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { builds, cookieJar, run as runWith } from './harness.mjs'

for (const [name, code] of Object.entries(builds)) {
  const run = (...args) => runWith(code, ...args)

  describe(`${name}: loading`, () => {
    it('replays calls made before it loaded and sends to the origin it was loaded from', () => {
      const r = run('https://acme.com/', cookieJar(), { src: 'http://localhost:8787/js/xstate.js', calls: [['init', 'pk_test'], ['track', 'Early']] })
      assert.equal(r.sent[0].to, 'http://localhost:8787/v1/collect')
      assert.equal(r.sent[0].key, 'pk_test')
      assert.deepEqual(r.events().map((e) => e.type), ['page', 'track'])
    })

    it('falls back to api.xstate.com when the browser cannot name the script', () => {
      const r = run('https://acme.com/', cookieJar(), { src: null })
      assert.equal(r.sent[0].to, 'https://api.xstate.com/v1/collect')
    })

    it('sends nothing before init', () => {
      const r = run('https://acme.com/', cookieJar(), { calls: [['track', 'Too early']] })
      assert.equal(r.sent.length, 0)
    })

    it('describes itself in every event', () => {
      const [page] = run('https://acme.com/').events()
      assert.deepEqual(page.context.library, { name: 'xstate.js', version: '2.2.0' })
      assert.equal(page.context.screen, '1440x900')
      assert.equal(page.context.viewport, '1440x900')
      assert.equal(page.context.locale, 'en-US')
      assert.match(page.timestamp, /^\d{4}-\d\d-\d\dT/)
    })
  })

  describe(`${name}: privacy`, () => {
    for (const [label, navigator] of [
      ['Global Privacy Control', { globalPrivacyControl: true }],
      ['Do Not Track', { doNotTrack: '1' }],
      ['automation (webdriver)', { webdriver: true }],
    ]) {
      it(`sends nothing under ${label}`, () => {
        const r = run('https://acme.com/', cookieJar(), { navigator })
        r.xstate('track', 'Ignored')
        assert.equal(r.sent.length, 0)
      })
    }

    it('respectDoNotTrack: false still sends under Do Not Track, but never under automation', () => {
      const options = { respectDoNotTrack: false }
      assert.equal(run('https://acme.com/', cookieJar(), { navigator: { doNotTrack: '1' }, options }).sent.length, 1)
      assert.equal(run('https://acme.com/', cookieJar(), { navigator: { webdriver: true }, options }).sent.length, 0)
    })
  })

  describe(`${name}: visitor id`, () => {
    it('is shared between the site and its subdomains through a cookie on the top domain', () => {
      const jar = cookieJar()
      const site = run('https://www.acme.com/pricing', jar)
      const app = run('https://go.acme.com/signup', jar)
      const id = site.sent[0].anonymousId
      assert.match(id, /^vis_[0-9a-f]{24}$/)
      assert.equal(app.sent[0].anonymousId, id)
      assert.equal(jar.jar.get('xstate_aid').domain, 'acme.com')
      assert.equal(jar.jar.has('xstate_t'), false, 'the probe cookie is removed')
    })

    it('continues the same visit across subdomains', () => {
      const jar = cookieJar()
      const site = run('https://acme.com/', jar)
      const app = run('https://go.acme.com/signup', jar)
      const visit = (r) => r.events()[0].context.session
      assert.match(visit(site).id, /^ses_[0-9a-f]{24}$/)
      assert.equal(visit(site).start, true)
      assert.equal(visit(app).id, visit(site).id)
      assert.equal(visit(app).start, false)
    })

    it('finds the registrable domain under a two-part public suffix', () => {
      const jar = cookieJar()
      run('https://shop.acme.co.uk/', jar)
      assert.equal(jar.jar.get('xstate_aid').domain, 'acme.co.uk')
    })

    it('moves an id from localStorage into the cookie', () => {
      const jar = cookieJar()
      const local = new Map([['xstate_aid', 'vis_000000000000000000000001']])
      const r = run('https://acme.com/', jar, { local })
      assert.equal(r.sent[0].anonymousId, 'vis_000000000000000000000001')
      assert.equal(decodeURIComponent(jar.jar.get('xstate_aid').value), 'vis_000000000000000000000001')
    })

    it('keeps to localStorage with cookie: false', () => {
      const jar = cookieJar()
      const r = run('https://acme.com/', jar, { options: { cookie: false } })
      assert.equal(jar.jar.size, 0)
      assert.equal(r.local.get('xstate_aid'), r.sent[0].anonymousId)
    })

    it('reset clears the cookie and starts a new visitor', () => {
      const jar = cookieJar()
      const r = run('https://acme.com/', jar)
      const before = r.sent[0].anonymousId
      r.xstate('reset')
      assert.equal(jar.jar.has('xstate_aid'), false)
      r.xstate('track', 'After reset')
      assert.notEqual(r.sent.at(-1).anonymousId, before)
    })

    it('uses a host-only cookie on localhost and IP addresses', () => {
      for (const url of ['http://localhost:3000/', 'http://127.0.0.1:8787/']) {
        const jar = cookieJar()
        const r = run(url, jar)
        assert.equal(jar.jar.get('xstate_aid').domain, new URL(url).hostname)
        assert.equal(decodeURIComponent(jar.jar.get('xstate_aid').value), r.sent[0].anonymousId)
      }
    })
  })

  describe(`${name}: where the visit came from`, () => {
    it('reads UTM tags, the first ad click id and the referrer on the first page', () => {
      const r = run('https://acme.com/?utm_source=news&utm_medium=email&utm_campaign=launch&gclid=abc&fbclid=def', cookieJar(), {
        referrer: 'https://www.google.com/search',
      })
      const [page] = r.events()
      assert.deepEqual(page.context.campaign, { source: 'news', medium: 'email', name: 'launch' })
      assert.deepEqual(page.context.clickId, { kind: 'gclid', value: 'abc' })
      assert.equal(page.context.referrer, 'https://www.google.com/search')
      assert.equal(page.properties.referrer, 'https://www.google.com/search')
    })

    it('ignores a referrer from the same site', () => {
      const [page] = run('https://acme.com/', cookieJar(), { referrer: 'https://www.acme.com/blog' }).events()
      assert.equal(page.context.referrer, undefined)
    })

    it('starts a new visit when the visitor arrives from a different campaign', () => {
      const jar = cookieJar()
      const first = run('https://acme.com/?utm_source=a', jar).events()[0].context.session
      const again = run('https://acme.com/pricing', jar).events()[0].context.session
      const other = run('https://acme.com/?utm_source=b', jar).events()[0].context.session
      assert.equal(again.id, first.id)
      assert.notEqual(other.id, first.id)
      assert.equal(other.start, true)
    })
  })

  describe(`${name}: calls`, () => {
    it('identify sends the user id, traits and hash', () => {
      const r = run('https://acme.com/')
      r.xstate('identify', 42, { email: 'a@acme.com' }, 'hash')
      r.xstate('identify', null, { email: 'lead@acme.com' })
      const [, user, lead] = r.events()
      assert.equal(user.type, 'identify')
      assert.equal(user.userId, '42')
      assert.equal(user.userHash, 'hash')
      assert.deepEqual(user.traits, { email: 'a@acme.com' })
      assert.equal(lead.userId, undefined)
      assert.deepEqual(lead.traits, { email: 'lead@acme.com' })
    })

    it('track sends the event name and properties', () => {
      const r = run('https://acme.com/')
      r.xstate('track', 'viewed_pricing', { plan: 'pro' })
      const track = r.events()[1]
      assert.equal(track.event, 'viewed_pricing')
      assert.deepEqual(track.properties, { plan: 'pro' })
      assert.equal(track.url, 'https://acme.com/')
    })

    it('records a page view on each route change, once per address', () => {
      const r = run('https://acme.com/')
      r.window.history.pushState(null, '', '/pricing')
      r.window.history.replaceState(null, '', '/pricing')
      r.xstate('page')
      const pages = r.events().filter((e) => e.type === 'page').map((e) => e.properties.path)
      assert.deepEqual(pages, ['/', '/pricing', '/pricing'])
    })

    it('records clicks on links to other sites, unless autocapture is off', () => {
      const link = (href) => ({ target: { closest: () => ({ href }) } })
      const r = run('https://acme.com/')
      for (const fn of r.listeners['document:click']) {
        fn(link('https://other.io/page'))
        fn(link('https://go.acme.com/signup'))
        fn(link('mailto:a@acme.com'))
      }
      const clicks = r.events().filter((e) => e.event === '$outbound_click')
      assert.deepEqual(clicks.map((e) => e.properties), [{ href: 'https://other.io/page', domain: 'other.io' }])

      const off = run('https://acme.com/', cookieJar(), { options: { autocapture: false } })
      for (const fn of off.listeners['document:click']) fn(link('https://other.io/page'))
      assert.equal(off.events().length, 1)
    })

    it('ignores unknown methods', () => {
      const r = run('https://acme.com/')
      r.xstate('nope', 1)
      assert.equal(r.events().length, 1)
    })
  })

  describe(`${name}: email click`, () => {
    it('takes ?xs_c= out of the address bar and sends it in an identify after the first page view', () => {
      const r = run('https://acme.com/pricing?a=1&xs_c=abc.1.2.sig&b=2#plans')
      const events = r.events()
      const [page, identify] = events
      assert.equal(page.type, 'page')
      assert.equal(page.url, 'https://acme.com/pricing?a=1&b=2#plans')
      assert.equal(page.properties.search, '?a=1&b=2')
      assert.equal(page.context.emailClick, true)
      assert.equal(identify.type, 'identify')
      assert.equal(identify.emailClick, 'abc.1.2.sig')
      assert.equal(identify.context.session.start, false, 'the identify stays in the same visit')
      assert.equal(events.length, 2)
    })

    it('removes the parameter wherever it is in the query', () => {
      for (const [from, to] of [
        ['https://acme.com/?xs_c=x', 'https://acme.com/'],
        ['https://acme.com/?xs_c=x&a=1', 'https://acme.com/?a=1'],
        ['https://acme.com/?a=1&xs_c=x', 'https://acme.com/?a=1'],
      ]) {
        assert.equal(run(from).events()[0].url, to)
      }
    })

    it('leaves the channel to UTM tags when the link has them', () => {
      const [page] = run('https://acme.com/?utm_source=news&xs_c=x').events()
      assert.equal(page.context.campaign.source, 'news')
      assert.equal(page.context.emailClick, true)
    })

    it('sends nothing extra without the parameter', () => {
      const events = run('https://acme.com/').events()
      assert.equal(events.length, 1)
      assert.equal(events[0].context.emailClick, undefined)
    })
  })
}

describe('version', () => {
  it('is the same in package.json, the code and the license comment of both files', async () => {
    const { readFileSync } = await import('node:fs')
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    assert.ok(builds.source.includes(`var VERSION = '${version}'`))
    for (const code of Object.values(builds)) assert.equal(/xstate\.js (\S+):/.exec(code)?.[1], version)
  })
})
