# Contributing

Thanks for helping. This repository is the browser script for xstate Analytics. It is deliberately small, has no
dependencies, and runs on other people's websites, so every change is weighed against size and privacy.

## What fits here

- Bugs: wrong page views, lost events, cookie or storage problems, single-page app routing.
- Browser compatibility fixes.
- Tests and documentation.

## What needs an issue first

- **Collecting anything new.** It changes what every site using xstate records about its visitors, so it also needs
  a change to the xstate docs and API. Describe what you'd want and why.
- Changes to what is sent to `/v1/collect`: the API checks every field.

## Working on it

```bash
npm install
npm run build   # src/xstate.js → dist/xstate.min.js
npm run check   # dist/ is up to date, and the tests pass on both files
```

Edit `src/xstate.js` only, then run `npm run build` and commit `dist/` with it. CI fails if `dist/` doesn't match
the source.

Keep the source in ES5 (`var`, `function`, no arrow functions or classes): it runs on any browser that visits a
customer's site, and the build only minifies it. Please keep pull requests focused and add a test for a fix.

## For maintainers

A release:

1. Bump `VERSION` and the version in the comment at the top of `src/xstate.js`, `version` in `package.json`, add a `CHANGELOG.md` entry.
2. `npm run build && npm run check`, commit, and tag `v<version>`.
3. In the xstate API, sync the new build and deploy it. The API serves the file; nothing is published to npm.
