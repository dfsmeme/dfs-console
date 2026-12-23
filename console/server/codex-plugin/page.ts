import { codexPageCopy } from '../copy/codex-plugin.ts'
import { EMBED_READY } from '../embed-ready.ts'

export const CONNECT_TOOL = 'workbench_connect'
export const LINK_TOOL = 'workbench_link'
export const OPEN_BROWSER_TOOL = 'workbench_open_browser'
export const START_TOOL = 'workbench_start'

export const WORKBENCH_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#ee3a3a" d="M3 3h9a9 9 0 0 1 0 18H3l8.3-9z"/></svg>',
)}`

const STYLE = `
:root { color-scheme: light; --bg: #fff; --fg: #1c1c1a; --muted: #6b6b66; --line: #e4e4df; --hover: #f3f3ef; }
:root[data-theme=dark] { color-scheme: dark; --bg: #181818; --fg: #ececea; --muted: #a2a29c; --line: #333330; --hover: #262624; }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { background: var(--bg); color: var(--fg); font: 14px/20px system-ui, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif; }
iframe { position: fixed; inset: 0; width: 100%; height: calc(100% - var(--covered, 0px)); border: 0; background: var(--bg); }
main { min-height: calc(100% - var(--covered, 0px)); display: flex; flex-direction: column; justify-content: center; gap: 12px; width: min(100% - 32px, 480px); margin: 0 auto; padding: 32px 0; }
h1 { margin: 0; font-size: 18px; line-height: 28px; font-weight: 600; }
p { margin: 0; color: var(--muted); }
.row { display: flex; flex-wrap: wrap; gap: 8px; }
button { min-height: 36px; padding: 0 14px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
button:hover { background: var(--hover); }
button:focus-visible, input:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
button:disabled { opacity: .6; cursor: default; }
button.primary { background: var(--fg); border-color: var(--fg); color: var(--bg); font-weight: 500; }
input { width: 100%; height: 36px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: inherit; font: 12px ui-monospace, monospace; }
section { margin-top: 8px; border-top: 1px solid var(--line); padding-top: 12px; }
h2 { margin: 0 0 4px; font-size: 12px; line-height: 16px; font-weight: 500; color: var(--muted); }
section button { display: block; width: 100%; border: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#room { position: fixed; left: 12px; bottom: 14px; min-height: 28px; padding: 0 10px; border-color: transparent; color: var(--muted); font-size: 12px; line-height: 16px; }
[hidden] { display: none !important; }
`

const SCRIPT = `
const { texts, frameOrigin, ready, tools } = JSON.parse(document.getElementById('config').textContent);
const $ = (id) => document.getElementById(id);
const waiting = new Map();
const BLOCKED_MS = 8000;
const CHAT_BAR_HEIGHT = 112;
const CHAT_BUBBLE_HEIGHT = 56;
const ROOM_KEY = 'dfs-chat-bar-minimized';
let copy = texts.zh;
let nextId = 0;
let path = '/';
let frame = null;
let blockedTimer = 0;
let run = 0;
let hostTellsRoom = false;
let chatMinimized = false;
try { chatMinimized = localStorage.getItem(ROOM_KEY) === '1'; } catch {}
let toolResult;
const firstResult = new Promise((resolve) => { toolResult = resolve; });

function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject });
    parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
  });
}

async function tool(name, args) {
  const result = await rpc('tools/call', { name, arguments: args });
  if (result.isError || !result.structuredContent) throw new Error(result.content?.[0]?.text || copy.failedTitle);
  return result.structuredContent;
}

function coveredHeight(rects) {
  const top = Math.min(...rects.map((rect) => rect.y));
  return top > innerHeight * 0.6 && rects.some((rect) => rect.width > innerWidth * 0.2) ? innerHeight - top : 0;
}

function cover(height) {
  document.documentElement.style.setProperty('--covered', height + 'px');
}

function guessRoom() {
  if (hostTellsRoom) return;
  cover(chatMinimized ? CHAT_BUBBLE_HEIGHT : CHAT_BAR_HEIGHT);
  $('room').textContent = chatMinimized ? copy.roomForChat : copy.lessRoom;
}

function showRoomButton() {
  $('room').hidden = hostTellsRoom || !frame || frame.hidden;
}

function applyContext(context) {
  const rects = context?.['openai/occludingRects'];
  if (rects) {
    hostTellsRoom = true;
    cover(coveredHeight(rects));
    showRoomButton();
  }
  if (context?.theme) document.documentElement.dataset.theme = context.theme;
  if (context?.locale) {
    copy = String(context.locale).toLowerCase().startsWith('zh') ? texts.zh : texts.en;
    document.documentElement.lang = context.locale;
  }
  guessRoom();
}

function button(label, action, primary) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  if (primary) element.className = 'primary';
  element.onclick = async () => {
    element.disabled = true;
    try { await action(element); } catch (error) { note(error.message); } finally { element.disabled = false; }
  };
  return element;
}

function note(text) {
  $('note').textContent = text;
  $('note').hidden = !text;
}

function show({ title, desc = '', actions = [], projects = [] }) {
  $('title').textContent = title;
  $('desc').textContent = desc;
  $('desc').hidden = !desc;
  $('actions').replaceChildren(...actions);
  $('link').hidden = true;
  note('');
  $('projects').hidden = !projects.length;
  $('projects-title').textContent = copy.projects;
  $('project-list').replaceChildren(...projects.map((project) => button(project.name, () => openLink('/p/' + encodeURIComponent(project.id)))));
  $('panel').hidden = false;
}

async function link(target) {
  return (await tool(tools.link, { path: target })).url;
}

async function openLink(target) {
  const { opened } = await tool(tools.browser, { path: target });
  if (!opened) await rpc('ui/open-link', { url: await link(target) });
}

async function copyLink() {
  const url = await link(path);
  try {
    await navigator.clipboard.writeText(url);
    note(copy.copied);
  } catch {
    $('link').value = url;
    $('link').hidden = false;
    $('link').select();
    note(copy.copyFailed);
  }
}

const retry = () => button(copy.retry, () => connect());
const browserActions = () => [button(copy.open, () => openLink(path), true), button(copy.copy, copyLink)];

function dropFrame() {
  clearTimeout(blockedTimer);
  frame?.remove();
  frame = null;
  showRoomButton();
}

function embed(url, projects) {
  dropFrame();
  frame = document.createElement('iframe');
  frame.allow = 'clipboard-read; clipboard-write; fullscreen; autoplay';
  frame.title = 'DFS Console';
  frame.hidden = true;
  frame.src = url;
  document.body.append(frame);
  blockedTimer = setTimeout(() => {
    show({ title: copy.blockedTitle, desc: copy.blockedDesc, actions: [retry(), ...browserActions()], projects });
  }, BLOCKED_MS);
}

function render(result) {
  if (result.state === 'stopped')
    return show({
      title: copy.stoppedTitle,
      desc: copy.stoppedDesc,
      actions: [button(copy.start, async (element) => {
        element.textContent = copy.starting;
        try { render(await tool(tools.start, { path })); } finally { element.textContent = copy.start; }
      }, true)],
    });
  if (result.state === 'outdated') return show({ title: copy.outdatedTitle, desc: copy.outdatedDesc, actions: [retry()] });
  if (result.state !== 'ready') return show({ title: copy.failedTitle, desc: result.message, actions: [retry()] });
  if (result.embedUrl && new URL(result.embedUrl).origin === frameOrigin) return embed(result.embedUrl, result.projects);
  show({
    title: copy.linkTitle,
    desc: result.embedUrl ? copy.reopenDesc : copy.linkDesc,
    actions: [...browserActions(), ...(frameOrigin && !result.embedUrl ? [retry()] : [])],
    projects: result.projects,
  });
  note(copy.pasteHint);
}

async function connect() {
  const current = ++run;
  dropFrame();
  show({ title: copy.connecting });
  try {
    const result = await tool(tools.connect, { path });
    if (current === run) render(result);
  } catch (error) {
    if (current === run) show({ title: copy.failedTitle, desc: error.message, actions: [retry()] });
  }
}

addEventListener('message', (event) => {
  const data = event.data;
  if (frame && event.source === frame.contentWindow) {
    if (event.origin !== frameOrigin || data?.type !== ready) return;
    clearTimeout(blockedTimer);
    frame.hidden = false;
    $('panel').hidden = true;
    showRoomButton();
    return;
  }
  if (event.source !== parent || data?.jsonrpc !== '2.0') return;
  if (data.id !== undefined && waiting.has(data.id)) {
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) reject(new Error(data.error.message));
    else resolve(data.result);
    return;
  }
  if (data.method === 'ui/notifications/tool-result') toolResult(data.params?.structuredContent);
  if (data.method === 'ui/notifications/host-context-changed') applyContext(data.params);
  if (data.method === 'openai/notifications/navigate' && typeof data.params?.url === 'string') {
    path = data.params.url;
    void connect();
  }
});

$('room').onclick = () => {
  chatMinimized = !chatMinimized;
  try { localStorage.setItem(ROOM_KEY, chatMinimized ? '1' : '0'); } catch {}
  guessRoom();
};

applyContext({ theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', locale: navigator.language });
rpc('ui/initialize', {
  protocolVersion: '2026-01-26',
  appInfo: { name: 'dfs-console', version: '1' },
  appCapabilities: { availableDisplayModes: ['fullscreen'] },
}).then(async (result) => {
  applyContext(result?.hostContext);
  parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized' }, '*');
  const linked = result?.hostContext?.['openai/deepLink']?.url;
  const opened = linked ? null : await Promise.race([firstResult, new Promise((resolve) => setTimeout(resolve, 1500))]);
  path = linked || opened?.path || '/';
  await connect();
});
`

function json(value: unknown) {
  return JSON.stringify(value).replaceAll('<', '\\u003c')
}

export function workbenchPage(frameOrigin: string | null) {
  const config = {
    texts: codexPageCopy,
    frameOrigin,
    ready: EMBED_READY,
    tools: { connect: CONNECT_TOOL, link: LINK_TOOL, browser: OPEN_BROWSER_TOOL, start: START_TOOL },
  }
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>DFS Console</title>
    <link rel="icon" href="${WORKBENCH_ICON}" />
    <style>${STYLE}</style>
  </head>
  <body>
    <main id="panel" hidden>
      <h1 id="title"></h1>
      <p id="desc"></p>
      <div class="row" id="actions"></div>
      <input id="link" readonly hidden aria-label="URL" />
      <p id="note" role="status" hidden></p>
      <section id="projects" hidden><h2 id="projects-title"></h2><div id="project-list"></div></section>
    </main>
    <button id="room" type="button" hidden></button>
    <script type="application/json" id="config">${json(config)}</script>
    <script>${SCRIPT}</script>
  </body>
</html>
`
}
