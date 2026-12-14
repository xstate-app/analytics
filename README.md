# xstate analytics script

[![CI](https://github.com/xstate-app/analytics/actions/workflows/ci.yml/badge.svg)](https://github.com/xstate-app/analytics/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

The browser script behind [xstate Analytics](https://xstate.com/docs/analytics). Websites add it to record page
views, events and visitors, and see them in xstate next to their email. This repository is its source, so you can
check exactly what it does on your visitors' browsers.

> **Not the state-machine library.** This is xstate the business email service at [xstate.com](https://xstate.com).
> It is unrelated to [XState](https://github.com/statelyai/xstate), the JavaScript state-machine library by Stately.

| | |
| - | - |
| Readable source | [`src/xstate.js`](src/xstate.js) |
| What sites load | `https://api.xstate.com/js/xstate.js`: [`dist/xstate.min.js`](dist/xstate.min.js), with its fallback address set to the API that serves it |
| Size | about 6 KB minified, 3 KB gzipped, no dependencies |
| Browsers | anything with `fetch` and `URL` (written in ES5, no build-time changes) |

## Install

Get your publishable key from **Metrics → Install code** in xstate, and paste this before `</head>` on every page:

```html
<script>
  window.xstate = window.xstate || function () { (xstate.q = xstate.q || []).push(arguments) }
  xstate('init', 'pk_live_your_publishable_key')
</script>
<script async src="https://api.xstate.com/js/xstate.js"></script>
```

The first script queues calls so you can make them before the file has loaded. The publishable key only adds
visitors and events, never reads them, so it is safe in a web page.

The full guide, including how to sign `identify` calls on your server, is at
[xstate.com/docs/analytics](https://xstate.com/docs/analytics).

## Calls

```js
xstate('init', key, { autocapture: true, cookie: true, respectDoNotTrack: true }) // options are optional
xstate('identify', userId, { email, name, plan: 'pro' }, userHash) // a signed-in user; userHash from your server
xstate('identify', null, { email: 'lead@example.com' })            // a lead from a form, no hash needed
xstate('track', 'Order Completed', { revenue: 96, currency: 'USD' })
xstate('page')                                                      // automatic on load and on route changes
xstate('reset')                                                     // on sign-out: the next visitor starts fresh
```

| Option | Default | |
| - | - | - |
| `autocapture` | `true` | Record clicks on links to other sites as `$outbound_click`. |
| `cookie` | `true` | Keep the visitor id in a first-party cookie shared with subdomains. `false`: local storage only, per origin. |
| `respectDoNotTrack` | `true` | Send nothing when the browser sends Global Privacy Control or Do Not Track. |

## What it collects

Sent with **every event**:

- a random visitor id and visit id (below)
- the page address, screen size, window size, browser language and time zone
- the time, and the script's name and version

Collected **automatically**:

- **Page views**: on load and on every route change in single-page apps (`history.pushState`, `replaceState`, back
  and forward), with the path, query, hash and page title.
- **Where the visit came from**, on its first page: UTM tags (`utm_source`, `utm_medium`, `utm_campaign`,
  `utm_term`, `utm_content`), the first ad click id (`gclid`, `gbraid`, `wbraid`, `msclkid`, `fbclid`, `ttclid`,
  `li_fat_id`, `twclid`), and the referrer unless it is the same site.
- **Time on page and scroll depth**, when the visitor leaves the page or hides the tab, if they stayed at least a
  second.
- **Outbound link clicks**: the link and its domain (turn off with `autocapture: false`).
- **Email clicks**: a page opened from a link in an email sent through xstate carries `?xs_c=<id>`. The script
  removes it from the address bar before recording the page, and sends it once so xstate can tie the visit to the
  person the email went to. The id is signed by xstate and expires an hour after the click.

Only what **you** send: `identify` traits and `track` properties.

It does **not** read form fields, keystrokes, mouse movement or page content, record sessions, take fingerprints, or
load any other script.

The xstate API that receives events also sees the visitor's IP address and browser (from the request), and works out
their rough location and device from them. See [Privacy](https://xstate.com/docs/analytics#privacy) for how long
that is kept and how to turn IP addresses off.

## Storage

| Key | Where | Holds |
| - | - | - |
| `xstate_aid` | cookie + local storage | the visitor id, `vis_` + 24 random hex characters |
| `xstate_sid` | cookie + local storage | the visit: its id (`ses_…`), last activity time, and what it came from |
| `xstate_t` | cookie, removed at once | a test cookie used once to find the site's top domain |

The cookie is first-party, `SameSite=Lax`, `Secure` on https, kept for a year, and set on the site's top domain
(`acme.com` for `www.acme.com`), so the marketing site and the app share one visitor. On `localhost` and IP addresses
it is host-only. If cookies are blocked, local storage is used; if both are blocked, ids live in memory for the page.

A visit ends after 30 minutes without activity, or when the visitor arrives from a different campaign or site.

## When nothing is sent

- The browser sends Global Privacy Control or Do Not Track (unless the site sets `respectDoNotTrack: false`).
- The page is driven by automation (`navigator.webdriver`), whatever the options.
- Before `init` is called.

## Sending

Events wait 300 ms and go in batches of up to 50 to `/v1/collect` on the address the script was loaded from, as
`text/plain` (so the browser skips a CORS preflight) with `keepalive`, so the last events survive leaving the page.
Failed requests are dropped, never retried.

## Development

```bash
npm install
npm run build   # src/xstate.js → dist/xstate.min.js
npm run check   # dist/ is up to date, and the tests pass on both files
```

The tests run the script in a fake browser page (`node:vm`) with a cookie jar that refuses public suffixes like a
real browser. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). The license covers the code, not the xstate name or logo.
