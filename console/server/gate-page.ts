import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import type { Language } from '@dfs/contracts'
import CircleCheck from 'lucide-react/icons/circle-check'
import DatabaseBackup from 'lucide-react/icons/database-backup'
import KeyRound from 'lucide-react/icons/key-round'
import LoaderCircle from 'lucide-react/icons/loader-circle'
import LockKeyhole from 'lucide-react/icons/lock-keyhole'
import Monitor from 'lucide-react/icons/monitor'
import Network from 'lucide-react/icons/network'
import QrCode from 'lucide-react/icons/qr-code'
import RotateCcw from 'lucide-react/icons/rotate-ccw'
import Terminal from 'lucide-react/icons/terminal'
import TriangleAlert from 'lucide-react/icons/triangle-alert'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ConsoleAddress } from '../shared/api.ts'
import { appCopy } from './copy/app.ts'
import { gatePageCopy } from './copy/gate-page.ts'
import { reachabilityCopy } from './copy/reachability.ts'
import { EMBED_READY } from './embed-ready.ts'

const webDir = new URL('../web/', import.meta.url)
const require = createRequire(import.meta.url)

const ALPHA = /--alpha\(\s*([^/()]+(?:\([^()]*\))?)\s*\/\s*([\d.]+%)\s*\)/g
const COLOR_REF = /var\((--color-[a-z0-9-]+)\)/g

function resolveColors(css: string, tailwindTheme: string) {
  const withoutAlpha = css.replace(ALPHA, (_, color: string, amount: string) => {
    return `color-mix(in oklab, ${color.trim()} ${amount}, transparent)`
  })
  const names = new Set(Array.from(withoutAlpha.matchAll(COLOR_REF), (match) => match[1]))
  const declarations = [...names].map((name) => {
    const value = new RegExp(`${name}:\\s*([^;]+);`).exec(tailwindTheme)?.[1]
    if (!value) throw new Error(`Tailwind theme has no ${name}`)
    return `${name}: ${value};`
  })
  return `:root { ${declarations.join(' ')} }\n${withoutAlpha}`
}

export function extractTheme(indexHtml: string, themeCss: string, tailwindTheme: string) {
  const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1]
  const light = /:root\s*\{[^}]*--background[^}]*\}/.exec(themeCss)?.[0]
  const dark = /\.dark\s*\{[^}]*--background[^}]*\}/.exec(themeCss)?.[0]
  if (!script || !light || !dark) throw new Error("Can't read the theme from web/index.html and @dfs/ui/theme.css")
  return { script, css: resolveColors(`${light}\n${dark}`, tailwindTheme) }
}

const FONT_PACKAGES = ['@fontsource-variable/inter', '@fontsource-variable/geist-mono']
const LATIN_FONT_FACE = /\/\* [a-z-]+-latin-wght-normal \*\/\s*(@font-face\s*\{[^}]*\})/
const FONT_FILE = /url\(\.\/(files\/[^)]+\.woff2)\)/

export function inlineLatinFontFace(fontCss: string, readFile: (file: string) => Buffer) {
  const face = LATIN_FONT_FACE.exec(fontCss)?.[1]
  const file = face ? FONT_FILE.exec(face)?.[1] : undefined
  if (!face || !file) throw new Error('No latin subset in the font CSS')
  return face.replace(FONT_FILE, `url(data:font/woff2;base64,${readFile(file).toString('base64')})`)
}

function loadFonts() {
  return FONT_PACKAGES.map((name) => {
    const cssPath = require.resolve(name)
    return inlineLatinFontFace(readFileSync(cssPath, 'utf8'), (file) =>
      readFileSync(new URL(file, pathToFileURL(cssPath))),
    )
  }).join('\n')
}

export function loadTheme() {
  const theme = extractTheme(
    readFileSync(new URL('index.html', webDir), 'utf8'),
    readFileSync(require.resolve('@dfs/ui/theme.css'), 'utf8'),
    readFileSync(require.resolve('tailwindcss/theme.css'), 'utf8'),
  )
  return { ...theme, css: `${loadFonts()}\n${theme.css}` }
}

type GateIcon = typeof CircleCheck

function svg(icon: GateIcon, className?: string) {
  return renderToStaticMarkup(createElement(icon, { 'aria-hidden': true, className }))
}

const STYLE = `
* { box-sizing: border-box; }
html { color-scheme: light; }
html.dark { color-scheme: dark; }
body {
  margin: 0; min-height: 100svh; padding: 0 16px;
  background: var(--background); color: var(--foreground);
  font: 14px/20px "Inter Variable", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.area { min-height: 80svh; padding: 48px 0; display: flex; align-items: center; justify-content: center; }
main, main > div { width: min(100%, 480px); display: flex; flex-direction: column; align-items: center; text-align: center; }
main > div { width: 100%; }
.media { position: relative; width: 36px; height: 36px; margin-bottom: 24px; }
.media > span {
  position: absolute; inset: 0; display: grid; place-items: center;
  border: 1px solid var(--border); border-radius: calc(var(--radius) - 2px); background: var(--card); color: var(--foreground);
}
.media > .face { box-shadow: 0 1px 2px color-mix(in oklab, #000 5%, transparent); }
.media > .ghost-l { transform-origin: bottom left; transform: translateX(-2px) rotate(-10deg) scale(0.84); }
.media > .ghost-r { transform-origin: bottom right; transform: translateX(2px) rotate(10deg) scale(0.84); }
.media svg { width: 18px; height: 18px; }
.media.destructive > .face { color: var(--destructive-foreground); }
.media.success > .face { color: var(--success-foreground); }
h1 { margin: 0; font-size: 18px; line-height: 28px; font-weight: 600; }
.desc { margin: 4px 0 0; color: var(--muted-foreground); text-wrap: pretty; }
.desc .sentence { display: block; text-wrap: balance; }
.desc.error { color: var(--destructive-foreground); }
.card {
  width: 100%; margin-top: 24px; overflow: hidden; text-align: left;
  border: 1px solid var(--border); border-radius: calc(var(--radius) + 4px);
  background: var(--card); color: var(--card-foreground); box-shadow: 0 1px 2px color-mix(in oklab, #000 5%, transparent);
}
.steps { margin: 0; padding: 0; list-style: none; }
.steps li { display: flex; gap: 12px; padding: 12px; }
.steps li + li { border-top: 1px solid var(--border); }
.step-icon {
  flex: none; display: grid; place-items: center; width: 32px; height: 32px;
  border-radius: calc(var(--radius) - 2px); background: var(--muted); color: var(--muted-foreground);
}
.step-icon svg { width: 16px; height: 16px; }
.step-title { font-weight: 500; }
.step-desc { margin-top: 2px; color: var(--muted-foreground); font-size: 12px; line-height: 16px; text-wrap: pretty; }
.keep { white-space: nowrap; }
.grow { flex: 1; min-width: 0; }
.code-form { display: flex; gap: 8px; margin-top: 8px; }
.code-form input {
  flex: 1; min-width: 0; height: 32px; padding: 0 10px; border: 1px solid var(--input); border-radius: calc(var(--radius) - 2px);
  background: var(--background); color: var(--foreground); font: 500 13px/1 "Geist Mono Variable", ui-monospace, "SFMono-Regular", Menlo, monospace;
  letter-spacing: 0.04em; text-transform: uppercase;
}
.code-form input::placeholder { color: var(--muted-foreground); opacity: 0.7; }
.code-form input:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.code-form button {
  flex: none; height: 32px; padding: 0 12px; border: 0; border-radius: calc(var(--radius) - 2px);
  background: var(--primary); color: var(--primary-foreground); font: inherit; font-weight: 500; cursor: pointer;
}
.code-form button:disabled { opacity: 0.6; cursor: default; }
.code-error { margin: 6px 0 0; color: var(--destructive-foreground); font-size: 12px; line-height: 16px; }
.card-footer { padding: 10px 12px; border-top: 1px solid var(--border); background: var(--muted); color: var(--muted-foreground); font-size: 12px; line-height: 16px; text-wrap: pretty; }
code {
  padding: 1px 5px; border-radius: 4px; background: var(--muted); color: var(--foreground);
  font-family: "Geist Mono Variable", ui-monospace, "SFMono-Regular", Menlo, monospace; font-size: 12px; white-space: nowrap;
}
.note { margin: 16px 0 0; color: var(--muted-foreground); font-size: 12px; line-height: 16px; text-wrap: balance; }
.button {
  display: inline-flex; align-items: center; justify-content: center; height: 36px; margin-top: 24px; padding: 0 14px;
  border-radius: var(--radius); background: var(--primary); color: var(--primary-foreground);
  font-weight: 500; text-decoration: none; box-shadow: 0 1px 2px color-mix(in oklab, #000 5%, transparent);
}
.button:hover { background: color-mix(in oklab, var(--primary) 90%, transparent); }
.button:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
@media (max-width: 767px) { .button { height: 40px; } }
[hidden] { display: none !important; }
`

function media(icon: GateIcon, tone: '' | 'destructive' | 'success' = '', iconClass?: string) {
  return `<div class="media ${tone}" aria-hidden="true"><span class="ghost-l"></span><span class="ghost-r"></span><span class="face">${svg(icon, iconClass)}</span></div>`
}

type GateCopy = (typeof gatePageCopy)['zh']

function howToPair(copy: GateCopy) {
  return `
<section class="card" aria-label="${copy.howToPair}">
  <ol class="steps">
    <li>
      <span class="step-icon">${svg(QrCode)}</span>
      <div>
        <div class="step-title">${copy.onPairedTitle}</div>
        <div class="step-desc">${copy.onPairedDesc}</div>
      </div>
    </li>
    <li>
      <span class="step-icon">${svg(KeyRound)}</span>
      <div class="grow">
        <div class="step-title">${copy.codeTitle}</div>
        <div class="step-desc">${copy.codeDesc}</div>
        <form class="code-form" data-pair-code>
          <input name="code" aria-label="${copy.codeLabel}" placeholder="XXXX-XXXX-XXXX" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="20" required />
          <button type="submit">${copy.pairButton}</button>
        </form>
        <p class="code-error" data-pair-error hidden></p>
      </div>
    </li>
    <li>
      <span class="step-icon">${svg(Terminal)}</span>
      <div>
        <div class="step-title">${copy.headlessTitle}</div>
        <div class="step-desc">${copy.headlessDesc}</div>
      </div>
    </li>
  </ol>
</section>
`
}

function clientOnlyWays(copy: GateCopy) {
  return `
<section class="card" aria-label="${copy.howToOpen}">
  <ol class="steps">
    <li>
      <span class="step-icon">${svg(Monitor)}</span>
      <div>
        <div class="step-title">${copy.clientTitle}</div>
        <div class="step-desc">${copy.clientDesc}</div>
      </div>
    </li>
    <li>
      <span class="step-icon">${svg(Network)}</span>
      <div>
        <div class="step-title">${copy.tailscaleTitle}</div>
        <div class="step-desc">${copy.tailscaleDesc}</div>
      </div>
    </li>
  </ol>
  <div class="card-footer">${copy.lanFooter}</div>
</section>
`
}

type PairFailures = (typeof appCopy)['zh']['pairFailures']

function failureScript(copy: GateCopy, failures: PairFailures) {
  return `
const failures = ${JSON.stringify(failures)};
const failureText = (body) => failures[body.reason] || body.error || ${JSON.stringify(copy.pairFailed)};
`
}

function codeScript(copy: GateCopy) {
  return `
for (const form of document.querySelectorAll('[data-pair-code]')) {
  const error = form.parentElement.querySelector('[data-pair-error]');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const code = form.elements.code.value;
    const button = form.querySelector('button');
    button.disabled = true;
    error.hidden = true;
    fetch('/api/pair', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: code }),
      credentials: 'same-origin',
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.ok) return location.replace('/');
        throw new Error(failureText(body));
      })
      .catch((failure) => {
        error.textContent = failure instanceof TypeError ? ${JSON.stringify(copy.cantConnect)} : failure.message;
        error.hidden = false;
        button.disabled = false;
      });
  });
}
`
}

const TARGET_SCRIPT = `
const params = new URLSearchParams(location.hash.slice(1));
const token = params.get('token');
const target = (() => {
  try {
    const url = new URL(params.get('to') || '/', location.origin);
    return url.origin === location.origin ? url.href : '/';
  } catch {
    return '/';
  }
})();
`

function pairScript(copy: GateCopy, ready = '') {
  return `${TARGET_SCRIPT}${ready}
history.replaceState(null, '', location.pathname + location.search);
const pending = document.getElementById('pending');
const failed = document.getElementById('failed');
const reason = document.getElementById('reason');
function showError(message) {
  pending.hidden = true;
  failed.hidden = false;
  reason.textContent = message;
}
if (!token) {
  showError(${JSON.stringify(copy.noToken)});
} else {
  fetch('/api/pair', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
    credentials: 'same-origin',
  })
    .then(async (res) => {
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) return location.replace(target);
      showError(failureText(body));
    })
    .catch(() => showError(${JSON.stringify(copy.cantConnect)}));
}
`
}

const PAIRED_SCRIPT = `${TARGET_SCRIPT}
const hadToken = Boolean(token);
history.replaceState(null, '', location.pathname + location.search);
if (params.has('to')) location.replace(target);
else document.getElementById('unused').hidden = !hadToken;
`

function page(theme: { script: string; css: string }, copy: GateCopy, title: string, body: string, script = '') {
  return `<!doctype html>
<html lang="${copy.htmlLang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="referrer" content="no-referrer" />
    <link rel="icon" href="data:," />
    <title>${title} · ${copy.titleSuffix}</title>
    <script>${theme.script}</script>
    <style>${theme.css}${STYLE}</style>
  </head>
  <body>
    <div class="area"><main>${body}</main></div>
    ${script ? `<script>${script}</script>` : ''}
  </body>
</html>
`
}

const ADDRESS_SLOT = '<!--current-address-->'

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

export function currentAddressNote(language: Language, address: ConsoleAddress | null) {
  if (!address?.url) return ''
  const copy = gatePageCopy[language]
  const labels = reachabilityCopy[language]
  return `<p class="desc" data-current-address="${address.kind}">${copy.currentAddress} <code>${escapeHtml(address.url)}</code><span class="sentence">${labels.kinds[address.kind]} · ${labels.audiences[address.audience]}</span></p>`
}

export function lockedPage(pages: GatePages, language: Language, address: ConsoleAddress | null) {
  return pages[language].locked.replace(ADDRESS_SLOT, currentAddressNote(language, address))
}

export interface GatePageSet {
  locked: string
  clientOnly: string
  pair: string
  paired: string
  embed: string
}

export type GatePages = Record<Language, GatePageSet>

function renderSet(theme: { script: string; css: string }, copy: GateCopy, failures: PairFailures): GatePageSet {
  const pairing = howToPair(copy)
  const failure = failureScript(copy, failures)
  return {
    clientOnly: page(
      theme,
      copy,
      copy.clientOnlyTitle,
      `${media(Monitor)}<h1>${copy.clientOnlyHeading}</h1>
<p class="desc">${copy.clientOnlyDesc}</p>
${clientOnlyWays(copy)}`,
    ),
    locked: page(
      theme,
      copy,
      copy.lockedTitle,
      `${media(LockKeyhole)}<h1>${copy.lockedTitle}</h1>
${ADDRESS_SLOT}
${pairing}`,
      `${failure}${codeScript(copy)}`,
    ),
    pair: page(
      theme,
      copy,
      copy.pairTitle,
      `<div id="pending">${media(LoaderCircle, '', 'spin')}<h1>${copy.pairing}</h1><p class="desc">${copy.pairingDesc}</p></div>
<div id="failed" hidden>${media(TriangleAlert, 'destructive')}<h1>${copy.pairFailed}</h1><p class="desc error" id="reason"></p>${pairing}</div>`,
      `${failure}${pairScript(copy)}${codeScript(copy)}`,
    ),
    paired: page(
      theme,
      copy,
      copy.pairedTitle,
      `${media(CircleCheck, 'success')}<h1>${copy.pairedHeading}</h1>
<p class="note" id="unused" hidden>${copy.unused}</p>
<a class="button" href="/">${copy.back}</a>`,
      PAIRED_SCRIPT,
    ),
    embed: page(
      theme,
      copy,
      copy.pairTitle,
      `<div id="pending">${media(LoaderCircle, '', 'spin')}<h1>${copy.pairing}</h1></div>
<div id="failed" hidden>${media(TriangleAlert, 'destructive')}<h1>${copy.pairFailed}</h1><p class="desc error" id="reason"></p><p class="note">${copy.embedRetry}</p></div>`,
      `${failure}${pairScript(copy, `parent.postMessage({ type: ${JSON.stringify(EMBED_READY)} }, '*');`)}`,
    ),
  }
}

export function renderGatePages(theme = loadTheme(), options: { resident?: boolean } = {}): GatePages {
  const pick = (copy: GateCopy): GateCopy =>
    options.resident ? { ...copy, headlessDesc: copy.residentHeadlessDesc } : copy
  return {
    zh: renderSet(theme, pick(gatePageCopy.zh), appCopy.zh.pairFailures),
    en: renderSet(theme, pick(gatePageCopy.en), appCopy.en.pairFailures),
  }
}

export interface RecoveryInfo {
  from: string
  to: string
  reason: string | null
  databases: string[]
  backup: string | null
  logs: string[]
  unit: string
}

const RECOVERY_STYLE = `
main.wide, main.wide > div:not(.media) { width: min(100%, 600px); }
.facts { margin: 0; padding: 0; }
.facts > div { padding: 10px 12px; }
.facts > div + div { border-top: 1px solid var(--border); }
.facts dt { color: var(--muted-foreground); font-size: 12px; line-height: 16px; }
.facts dd { margin: 2px 0 0; }
.facts dd + dd { margin-top: 4px; }
.path { white-space: normal; word-break: break-all; }
.steps code { display: inline-block; margin-top: 4px; }
`

export function recoveryPage(language: Language, info: RecoveryInfo, theme = loadTheme()) {
  const copy = gatePageCopy[language]
  const path = (text: string) => `<code class="path">${escapeHtml(text)}</code>`
  const fact = (title: string, values: string[]) =>
    values.length ? `<div><dt>${title}</dt>${values.map((value) => `<dd>${value}</dd>`).join('')}</div>` : ''
  const step = (icon: GateIcon, title: string, command: string | null) => `
    <li>
      <span class="step-icon">${svg(icon)}</span>
      <div class="grow">
        <div class="step-title">${title}</div>
        ${command ? `<code class="path">${escapeHtml(command)}</code>` : ''}
      </div>
    </li>`
  const body = `
${media(TriangleAlert, 'destructive')}
<h1>${copy.recoveryTitle}</h1>
<p class="desc">${escapeHtml(copy.recoveryDesc(info.to, info.from))}</p>
<section class="card" data-recovery>
  <dl class="facts">
    ${fact(copy.recoveryWhy, info.reason ? [escapeHtml(info.reason)] : [])}
    ${fact(copy.recoveryDatabases, info.databases.map(path))}
    ${fact(copy.recoveryBackup, info.backup ? [path(info.backup)] : [])}
    ${fact(copy.recoveryLogs, info.logs.map(path))}
  </dl>
</section>
<section class="card" aria-label="${copy.recoveryHow}">
  <ol class="steps">
    ${step(Terminal, copy.recoveryStop, process.platform === 'win32' ? 'dfs-console stop --force' : `systemctl --user stop ${info.unit}`)}
    ${step(DatabaseBackup, copy.recoveryRestore, null)}
    ${step(RotateCcw, copy.recoveryLeave, 'dfs-console update --leave-recovery')}
  </ol>
</section>`
  return page({ script: theme.script, css: `${theme.css}${RECOVERY_STYLE}` }, copy, copy.recoveryTitle, body).replace(
    '<main>',
    '<main class="wide">',
  )
}
