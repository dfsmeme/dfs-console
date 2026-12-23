import { ambientLanguage, copyOf, formatDateTime, setAmbientLanguage } from '@dfs/contracts'
import type { AddInput, ClientState, ClientView, ConnectionItem, DesktopClientApi } from '../client/ui-state.ts'
import { appCopy } from '../copy/ui/app.ts'
import { type Child, h, icon, patchChildren } from './dom.ts'
import { updatePanel } from './updates.ts'

declare global {
  interface Window {
    dfsClient: DesktopClientApi
  }
}

const api = window.dfsClient
const root = document.getElementById('app') as HTMLElement
const mac = navigator.userAgent.includes('Mac')
let state: ClientState | null = null
let ticker: number | null = null

const ui = {
  dialog: null as { address: string } | null,
  target: '',
  code: '',
  adding: false,
  addError: null as string | null,
  renamingId: null as string | null,
  renameError: null as string | null,
  confirmId: null as string | null,
  removing: false,
  rowError: null as { id: string; text: string } | null,
  updateActing: false,
}

function setUi(patch: Partial<typeof ui>, focus?: string) {
  Object.assign(ui, patch)
  render()
  if (!focus) return
  const target = root.querySelector<HTMLElement>(focus)
  target?.focus()
  if (target instanceof HTMLInputElement) target.select()
}

function focusFirst(...selectors: string[]) {
  for (const selector of selectors) {
    const target = root.querySelector<HTMLElement>(selector)
    if (target) return target.focus()
  }
}

function when(at: number | null) {
  const copy = copyOf(appCopy)
  if (!at) return copy.never
  const date = new Date(at)
  const now = new Date()
  const diff = now.getTime() - at
  if (diff < 60_000) return copy.justNow
  if (diff < 60 * 60_000) return copy.minutesAgo(Math.floor(diff / 60_000))
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (at >= dayStart) return copy.today(time)
  if (at >= dayStart - 86_400_000) return copy.yesterday(time)
  const year = date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const }
  const language = ambientLanguage()
  return `${formatDateTime(date, language, { month: language === 'en' ? 'short' : 'long', day: 'numeric', ...year })} ${time}`
}

const byId = (id: string) => state?.connections.find((connection) => connection.id === id)
const inRow = (id: string, selector: string) => `[data-connection="${id}"] ${selector}`
const isLink = (text: string) => text.includes('#token=')

function showAdd(address = '') {
  setUi({ dialog: { address }, target: address, code: '', addError: null })
}

async function submitAdd() {
  if (ui.adding) return
  const link = isLink(ui.target)
  const input: AddInput = link ? { link: ui.target } : { address: ui.target, code: ui.code }
  setUi({ adding: true, addError: null })
  const result = await api.add(input).catch((error: Error) => ({ ok: false as const, error: error.message }))
  if (result.ok) setUi({ adding: false, dialog: null, target: '', code: '' })
  else setUi({ adding: false, addError: result.error }, link || !ui.target.trim() ? '#pair-target' : '#pair-code')
}

function addForm(cancel: Child) {
  const copy = copyOf(appCopy)
  const link = isLink(ui.target)
  const field = (id: string, label: string, hint: string, props: Parameters<typeof h>[1]) =>
    h(
      'div',
      { class: 'field' },
      h('label', { for: id }, label),
      h('input', {
        id,
        spellcheck: 'false',
        autocomplete: 'off',
        'aria-describedby': `${id}-hint${ui.addError ? ' pair-error' : ''}`,
        ...props,
      }),
      h('p', { class: 'hint', id: `${id}-hint` }, hint),
    )
  return h(
    'form',
    {
      'data-add-form': true,
      onsubmit: (event) => {
        event.preventDefault()
        void submitAdd()
      },
    },
    field('pair-target', copy.linkOrAddress, copy.linkHint, {
      class: 'input mono',
      placeholder: 'http://192.168.1.5:9010/pair#token=…',
      value: ui.target,
      readonly: ui.adding,
      autofocus: !ui.dialog?.address,
      oninput: (event) => setUi({ target: (event.currentTarget as HTMLInputElement).value }),
    }),
    field('pair-code', copy.code, link ? copy.codeInLink : copy.codeHint, {
      class: 'input mono code',
      placeholder: 'XXXX-XXXX-XXXX',
      maxlength: '20',
      value: ui.code,
      disabled: link,
      readonly: ui.adding,
      autofocus: Boolean(ui.dialog?.address),
      oninput: (event) => setUi({ code: (event.currentTarget as HTMLInputElement).value }),
    }),
    h('p', { class: 'form-error', id: 'pair-error', role: 'alert', 'data-add-error': true }, ui.addError),
    h(
      'div',
      { class: 'form-actions' },
      cancel,
      h(
        'button',
        { type: 'submit', class: 'button primary', 'data-key': 'submit', disabled: ui.adding, 'data-add-submit': true },
        ui.adding && icon('loader_circle', 'spin'),
        ui.adding ? copy.pairing : copy.pairConnect,
      ),
    ),
  )
}

function addDialog() {
  if (!ui.dialog) return null
  const copy = copyOf(appCopy)
  return h(
    'dialog',
    {
      class: 'dialog',
      'data-key': 'dialog',
      'aria-labelledby': 'add-title',
      oncancel: (event) => {
        if (ui.adding) event.preventDefault()
      },
      onclose: () => setUi({ dialog: null, addError: null }),
    },
    h('h1', { id: 'add-title' }, ui.dialog.address ? copy.repair : copy.addConsole),
    addForm(
      h(
        'button',
        {
          type: 'button',
          class: 'button ghost',
          'data-key': 'cancel',
          disabled: ui.adding,
          onclick: () => root.querySelector('dialog')?.close(),
        },
        copy.cancel,
      ),
    ),
  )
}

async function rename(id: string) {
  const name = root.querySelector<HTMLInputElement>(inRow(id, 'input'))?.value ?? ''
  const result = await api.rename(id, name)
  if (result.ok) setUi({ renamingId: null, renameError: null }, inRow(id, '[data-rename]'))
  else setUi({ renameError: result.error }, inRow(id, 'input'))
}

async function remove(id: string) {
  setUi({ removing: true })
  const index = state?.connections.findIndex((connection) => connection.id === id) ?? 0
  const result = await api.remove(id).catch((error: Error) => ({ ok: false as const, error: error.message }))
  const rest = state?.connections.filter((connection) => connection.id !== id) ?? []
  const next = result.ok ? rest[Math.min(index, rest.length - 1)]?.id : id
  setUi(
    { removing: false, confirmId: null, rowError: result.ok ? null : { id, text: result.error } },
    next ? inRow(next, '[data-open]') : '#pair-target',
  )
}

function rowActions(connection: ConnectionItem, index: number, compact: boolean): Child[] {
  const copy = copyOf(appCopy)
  const { id } = connection
  const current = state?.currentId === id
  if (ui.confirmId === id && !compact)
    return [
      h(
        'button',
        {
          type: 'button',
          class: 'button ghost',
          'data-key': 'keep',
          'data-keep': true,
          disabled: ui.removing,
          onclick: () => setUi({ confirmId: null }, inRow(id, '[data-remove]')),
        },
        copy.cancel,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'button danger',
          'data-key': 'confirm',
          'data-confirm-delete': true,
          disabled: ui.removing,
          onclick: () => void remove(id),
        },
        ui.removing ? copy.revoking : copy.removeRevoke,
      ),
    ]
  const shortcut = index < 9 ? index + 1 : null
  const open = h(
    'button',
    {
      type: 'button',
      class: `button${current && !compact ? ' primary' : ''}`,
      'data-key': 'open',
      'data-open': id,
      'aria-label': `${connection.revoked ? copy.repair : current ? copy.backToConsole : copy.open} ${connection.name}`,
      'aria-keyshortcuts': shortcut ? `${mac ? 'Meta' : 'Control'}+${shortcut}` : undefined,
      onclick: () => (connection.revoked ? showAdd(connection.origin) : void api.open(id)),
    },
    connection.revoked ? copy.repair : current && !compact ? copy.backToConsole : copy.open,
  )
  if (compact) return [open]
  const tool = (mark: string, name: 'pencil' | 'trash_2', label: string, onclick: () => void) =>
    h(
      'button',
      {
        type: 'button',
        class: 'button ghost square',
        'data-key': mark,
        [`data-${mark}`]: true,
        'aria-label': `${label} ${connection.name}`,
        title: label,
        onclick,
      },
      icon(name),
    )
  return [
    shortcut ? h('kbd', { 'data-key': 'shortcut', 'aria-hidden': 'true' }, `${mac ? '⌘' : 'Ctrl+'}${shortcut}`) : null,
    open,
    tool('rename', 'pencil', copy.rename, () =>
      setUi({ renamingId: id, renameError: null, confirmId: null }, inRow(id, 'input')),
    ),
    tool('remove', 'trash_2', copy.remove, () =>
      setUi({ confirmId: id, renamingId: null, rowError: null }, inRow(id, '[data-keep]')),
    ),
  ]
}

function renameForm(connection: ConnectionItem) {
  const copy = copyOf(appCopy)
  return h(
    'form',
    {
      class: 'rename',
      'data-key': 'rename-form',
      onsubmit: (event) => {
        event.preventDefault()
        void rename(connection.id)
      },
    },
    h('input', { class: 'input', maxlength: '80', value: connection.name, 'aria-label': copy.newName }),
    h('button', { type: 'submit', class: 'button primary' }, copy.save),
    h(
      'button',
      {
        type: 'button',
        class: 'button ghost',
        onclick: () => setUi({ renamingId: null, renameError: null }, inRow(connection.id, '[data-rename]')),
      },
      copy.cancel,
    ),
  )
}

function address(connection: ConnectionItem) {
  return h(
    'span',
    { class: 'address', title: connection.origin },
    `${connection.kindName} · `,
    h('code', {}, connection.origin.replace(/^https?:\/\//, '')),
  )
}

function connectionRow(connection: ConnectionItem, index: number, compact: boolean) {
  const copy = copyOf(appCopy)
  const { id, host } = connection
  const renaming = ui.renamingId === id && !compact
  const failure = (renaming && ui.renameError) || (ui.rowError?.id === id && ui.rowError.text)
  const problem = failure || (!compact && connection.lastError)
  return h(
    'li',
    {
      class: 'row',
      'data-key': id,
      'data-connection': id,
      onkeydown: (event) => {
        if ((event as KeyboardEvent).key !== 'Escape' || ui.removing) return
        if (ui.renamingId === id) setUi({ renamingId: null, renameError: null }, inRow(id, '[data-rename]'))
        else if (ui.confirmId === id) setUi({ confirmId: null }, inRow(id, '[data-remove]'))
      },
    },
    renaming
      ? renameForm(connection)
      : h(
          'div',
          { class: 'row-text', 'data-key': 'text' },
          h('div', { class: 'name', title: connection.name }, connection.name),
          h(
            'div',
            { class: 'meta' },
            address(connection),
            h('span', {}, copy.lastConnected(when(connection.lastConnectedAt))),
          ),
          state?.development &&
            host &&
            h(
              'div',
              { class: 'meta mono' },
              `${host.hostName && connection.name !== host.hostName ? `${host.hostName} · ` : ''}${host.version ?? copy.unknownVersion}`,
            ),
        ),
    !renaming && h('div', { class: 'actions', 'data-key': 'actions' }, ...rowActions(connection, index, compact)),
    problem &&
      h(
        'div',
        { class: 'problem', 'data-key': 'problem', role: failure ? 'alert' : undefined },
        icon('circle_alert'),
        h('span', {}, problem),
      ),
  )
}

function moveBetweenRows(event: Event) {
  const { key, currentTarget, target } = event as KeyboardEvent
  const step = { ArrowDown: 1, ArrowUp: -1 }[key]
  if (!step || target instanceof HTMLInputElement) return
  const buttons = [...(currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-open]')]
  const row = (target as HTMLElement).closest('.row')
  const next = buttons[buttons.findIndex((button) => row?.contains(button)) + step]
  if (!next) return
  event.preventDefault()
  next.focus()
}

function rows(connections: ConnectionItem[], compact: boolean) {
  const all = state?.connections ?? []
  return h(
    'ul',
    { class: 'rows', 'data-key': 'rows', 'aria-label': copyOf(appCopy).consoles, onkeydown: moveBetweenRows },
    ...connections.map((connection) => connectionRow(connection, all.indexOf(connection), compact)),
  )
}

function alerts(): Child[] {
  if (!state) return []
  const copy = copyOf(appCopy)
  const keyring = { system: null, weak: copy.basicStorage, none: copy.noEncryption }[state.keyring]
  return [
    state.notice &&
      h(
        'div',
        { class: 'alert info', role: 'status', 'data-key': 'notice', 'data-notice': true },
        icon('info'),
        state.notice,
      ),
    keyring &&
      h(
        'div',
        { class: 'alert warning', 'data-key': 'keyring', 'data-keyring': state.keyring },
        icon('triangle_alert'),
        keyring,
      ),
  ]
}

function topbar(list: boolean) {
  const copy = copyOf(appCopy)
  return h(
    'header',
    { class: 'topbar', 'data-key': 'topbar' },
    list
      ? h('h1', { 'data-key': 'title' }, copy.connections)
      : h(
          'button',
          {
            type: 'button',
            class: 'button ghost',
            'data-key': 'back',
            'data-back': true,
            onclick: () => void api.showList(),
          },
          icon('arrow_left'),
          copy.connections,
        ),
    state?.development && h('code', { 'data-key': 'dev' }, `${copy.devClient} v${state.version}`),
    list &&
      Boolean(state?.connections.length) &&
      h(
        'button',
        { type: 'button', class: 'button end', 'data-key': 'add', 'data-add': true, onclick: () => showAdd() },
        icon('plus'),
        copy.addConsole,
      ),
  )
}

function footer() {
  const copy = copyOf(appCopy)
  const dev = state?.development
  if (dev)
    return h(
      'footer',
      { class: 'footer', 'data-key': 'footer' },
      h('span', { class: 'mono' }, dev.version ? copy.pageVersion(dev.version) : copy.builtIn),
      h('span', { role: 'status', 'data-sync': dev.status }, copy[dev.status]),
    )
  return state?.update
    ? null
    : h('footer', { class: 'footer', 'data-key': 'footer' }, copy.version(state?.version ?? ''))
}

function listView() {
  const copy = copyOf(appCopy)
  const connections = state?.connections ?? []
  const update = state?.update
  return h(
    'main',
    { class: 'content', 'data-key': 'list' },
    ...alerts(),
    connections.length
      ? rows(connections, false)
      : h(
          'section',
          { class: 'first', 'data-key': 'first', 'aria-labelledby': 'first-title' },
          h('h2', { id: 'first-title' }, copy.addConsole),
          addForm(null),
        ),
    update &&
      updatePanel(
        update,
        api,
        (run) => {
          setUi({ updateActing: true })
          void run().finally(() => setUi({ updateActing: false }))
        },
        ui.updateActing,
      ),
  )
}

function stateView(id: string, ...children: Child[]) {
  const copy = copyOf(appCopy)
  const rest = (state?.connections ?? []).filter((connection) => connection.id !== id)
  return h(
    'main',
    { class: 'content state-page', 'data-key': `state-${id}` },
    h('div', { class: 'state', 'data-key': 'state' }, ...children),
    rest.length > 0 &&
      h(
        'section',
        { class: 'others', 'data-key': 'others', 'aria-label': copy.otherConsoles },
        h('h2', {}, copy.otherConsoles),
        rows(rest, true),
      ),
  )
}

function connectingView(id: string) {
  const connection = byId(id)
  return h(
    'main',
    { class: 'content state-page', 'data-key': `state-${id}` },
    h(
      'div',
      { class: 'state late', 'data-key': 'connecting', role: 'status' },
      h('span', { class: 'state-icon' }, icon('loader_circle', 'spin')),
      h('h1', {}, copyOf(appCopy).connecting(connection?.name ?? '')),
      connection && h('p', { class: 'meta' }, address(connection)),
    ),
  )
}

function offlineView({ id, error, retryAt, retrying, kept }: Extract<ClientView, { kind: 'offline' }>) {
  const copy = copyOf(appCopy)
  const connection = byId(id)
  const seconds = retryAt === null ? 0 : Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
  return stateView(
    id,
    h('span', { class: 'state-icon' }, icon('wifi_off')),
    h(
      'div',
      { class: 'state-text', role: 'alert' },
      h('h1', { 'data-offline': id }, copy.cantReach(connection?.name ?? '')),
      h('p', {}, error),
      kept && h('p', { 'data-kept': true }, copy.pageKept),
    ),
    connection &&
      h(
        'p',
        { class: 'meta' },
        address(connection),
        h('span', {}, copy.lastConnected(when(connection.lastConnectedAt))),
      ),
    h(
      'button',
      {
        type: 'button',
        class: 'button primary large',
        'data-key': 'retry',
        'data-retry': true,
        'aria-disabled': retrying ? 'true' : undefined,
        onclick: () => {
          if (!retrying) void api.retry()
        },
      },
      icon(retrying ? 'loader_circle' : 'refresh_cw', retrying ? 'spin' : undefined),
      retrying ? copy.retrying : copy.retry,
    ),
    h('p', { class: 'meta countdown', 'data-retry-in': true }, seconds > 0 && copy.retryIn(seconds)),
  )
}

function revokedView(id: string) {
  const copy = copyOf(appCopy)
  const connection = byId(id)
  return stateView(
    id,
    h('span', { class: 'state-icon' }, icon('lock_keyhole')),
    h(
      'div',
      { class: 'state-text', role: 'alert' },
      h('h1', { 'data-revoked': id }, copy.revokedTitle(connection?.name ?? '')),
      h('p', {}, copy.revokedBody),
    ),
    connection && h('p', { class: 'meta' }, address(connection)),
    h(
      'button',
      {
        type: 'button',
        class: 'button primary large',
        'data-key': 'repair',
        'data-repair': true,
        onclick: () => showAdd(connection?.origin),
      },
      icon('key_round'),
      copy.repair,
    ),
  )
}

function viewOf(view: ClientView) {
  if (view.kind === 'open') return connectingView(view.id)
  if (view.kind === 'offline') return offlineView(view)
  if (view.kind === 'revoked') return revokedView(view.id)
  return listView()
}

function render() {
  if (!state) return
  const { view, language, development } = state
  setAmbientLanguage(language)
  document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
  const next = document.createDocumentFragment()
  const list = view.kind === 'list'
  next.append(...[topbar(list), viewOf(view), footer(), addDialog()].filter((part) => part !== null))
  patchChildren(root, next)
  const dialog = root.querySelector('dialog')
  if (dialog && !dialog.open) dialog.showModal()
  root.setAttribute('aria-busy', 'false')
  root.dataset.view = view.kind
  root.toggleAttribute(
    'data-editing',
    Boolean(development && (ui.dialog || ui.adding || ui.renamingId || ui.confirmId || ui.target || ui.code)),
  )
  const ticking = view.kind === 'offline' && view.retryAt !== null
  if (ticking && ticker === null) ticker = window.setInterval(render, 1000)
  if (!ticking && ticker !== null) {
    window.clearInterval(ticker)
    ticker = null
  }
}

function receive(next: ClientState) {
  const before = state?.view
  const moved = before?.kind !== next.view.kind
  state = next
  if (moved) Object.assign(ui, { renamingId: null, confirmId: null, rowError: null })
  if (moved && next.view.kind === 'open') ui.dialog = null
  render()
  const { view } = next
  const showUpdates = view.kind === 'list' && view.updates && !(before?.kind === 'list' && before.updates)
  if (showUpdates) focusFirst('[data-local-check]')
  else if (moved && !root.contains(document.activeElement))
    focusFirst('[data-retry]', '[data-repair]', '.primary[data-open]', '[data-open]')
}

window.addEventListener('online', () => {
  if (state?.view.kind === 'offline') void api.retry()
})
api.onState(receive)
void api.state().then(receive)
