// Minifies src/xstate.js into dist/xstate.min.js, the file https://api.xstate.com/js/xstate.js serves.
// dist/ is checked in so anyone can compare it with what the API serves. `--check` fails if dist/ is out of date.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { transformSync } from 'esbuild'

const source = readFileSync(new URL('../src/xstate.js', import.meta.url), 'utf8')
const out = new URL('../dist/xstate.min.js', import.meta.url)
const { code } = transformSync(source, { minify: true, target: 'es5', legalComments: 'inline' })

if (process.argv.includes('--check')) {
  let current = ''
  try {
    current = readFileSync(out, 'utf8')
  } catch {}
  if (current !== code) {
    console.error('dist/xstate.min.js is out of date: run npm run build and commit it.')
    process.exit(1)
  }
  console.log('dist/xstate.min.js is up to date.')
} else {
  mkdirSync(new URL('../dist/', import.meta.url), { recursive: true })
  writeFileSync(out, code)
  console.log(`dist/xstate.min.js: ${code.length} bytes`)
}
