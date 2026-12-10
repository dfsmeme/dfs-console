import { ambientLanguage, copyOf, formatDateTime, setAmbientLanguage } from '@dfs/contracts'
import type { AddInput, ClientState, ConnectionItem, DesktopClientApi } from '../client/ui-state.ts'
import { appCopy } from '../copy/ui/app.ts'
import { ICONS, type IconName } from './icons.ts'

declare global {
  interface Window {
    dfsClient: DesktopClientApi
  }
}

type Child = Node | string | null | false | undefined
type Props = Record<string, string | boolean | ((event: Event) => void) | undefined>

function h(tag: string, props: Props = {}, ...children: Child[]) {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue
    if (typeof value === 'function') element.addEventListener(key.slice(2).toLowerCase(), value)
    else if (value === true) element.setAttribute(key, '')
    else element.setAttribute(key, value)
  }
  for (const child of children) {
    if (child === null || child === false || child === undefined) continue
    element.append(child)
  }
  return element
}

function icon(name: IconName, className?: string) {
  const holder = document.createElement('span')
  holder.innerHTML = ICONS[name]
  const svg = holder.firstElementChild as SVGElement
  if (className) svg.setAttribute('class', className)
  return svg
}

const api = window.dfsClient
const root = document.getElementById('app') as HTMLElement
let state: ClientState | null = null

const ui = {
  tab: 'link' as 'link' | 'code',
  adding: false,
  addError: null as string | null,
  renamingId: null as string | null,
  renameError: null as string | null,
  confirmDeleteId: null as string | null,
  removing: null as string | null,
  rowError: null as { id: string; text: string } | null,
}

const linkInput = h('input', {
  class: 'input mono',
  id: 'pair-link',
  placeholder: 'http://192.168.1.5:9010/pair#token=…',
  spellcheck: 'false',
  autocomplete: 'off',
}) as HTMLInputElement
const addressInput = h('input', {
  class: 'input mono',
  id: 'pair-address',
  spellcheck: 'false',
  autocomplete: 'off',
}) as HTMLInputElement
const codeInput = h('input', {
  class: 'input code',
  id: 'pair-code',
  placeholder: 'XXXX-XXXX-XXXX',
  spellcheck: 'false',
  autocomplete: 'one-time-code',
  maxlength: '20',
}) as HTMLInputElement
const renameInput = h('input', { class: 'input', maxlength: '80' }) as HTMLInputElement

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function when(at: number | null) {
  if (!at) return copyOf(appCopy).never
  const date = new Date(at)
  const now = new Date()
  const diff = now.getTime() - at
  if (diff < 60_000) return copyOf(appCopy).justNow
  if (diff < 60 * 60_000) return copyOf(appCopy).minutesAgo(Math.floor(diff / 60_000))
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (at >= dayStart) return copyOf(appCopy).today(time)
  if (at >= dayStart - 86_400_000) return copyOf(appCopy).yesterday(time)
  const sameYear = date.getFullYear() === now.getFullYear()
  if (ambientLanguage() === 'en')
    return `${formatDateTime(date, 'en', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} ${time}`
  const day = `${date.getMonth() + 1}\u6708${date.getDate()}\u65e5 ${time}`
  return sameYear ? day : `${date.getFullYear()}\u5e74${day}`
}

function byId(id: string) {
  return state?.connections.find((connection) => connection.id === id) ?? null
}

function setUi(patch: Partial<typeof ui>) {
  Object.assign(ui, patch)
  render()
}

async function submitAdd(event: Event) {
  event.preventDefault()
  if (ui.adding) return
  const input: AddInput =
    ui.tab === 'link' ? { link: linkInput.value } : { address: addressInput.value, code: codeInput.value }
  setUi({ adding: true, addError: null })
  const result = await api.add(input).catch((error: Error) => ({ ok: false as const, error: error.message }))
  if (result.ok) {
    linkInput.value = ''
    codeInput.value = ''
    addressInput.value = ''
    setUi({ adding: false })
  } else setUi({ adding: false, addError: result.error })
}

function addForm() {
  const tab = (id: 'link' | 'code', label: string) =>
    h(
      'button',
      {
        type: 'button',
        class: 'tab',
        role: 'tab',
        'aria-selected': String(ui.tab === id),
        'data-tab': id,
        onClick: () => setUi({ tab: id, addError: null }),
      },
      label,
    )
  const fields =
    ui.tab === 'link'
      ? [
          h(
            'div',
            { class: 'field' },
            h('label', { for: 'pair-link' }, copyOf(appCopy).pairLink),
            linkInput,
            h('p', { class: 'hint' }, copyOf(appCopy).pairLinkHint),
          ),
        ]
      : [
          h(
            'div',
            { class: 'field' },
            h('label', { for: 'pair-address' }, copyOf(appCopy).address),
            addressInput,
            h('p', { class: 'hint' }, copyOf(appCopy).addressHint),
          ),
          h('div', { class: 'field' }, h('label', { for: 'pair-code' }, copyOf(appCopy).code), codeInput),
        ]
  return h(
    'form',
    { onSubmit: (event) => void submitAdd(event), 'data-add-form': true },
    h(
      'div',
      { class: 'tabs', role: 'tablist' },
      tab('link', copyOf(appCopy).pasteLink),
      tab('code', copyOf(appCopy).enterCode),
    ),
    ...fields,
    ui.addError ? h('p', { class: 'form-error', role: 'alert', 'data-add-error': true }, ui.addError) : null,
    h(
      'button',
      { type: 'submit', class: 'button primary', disabled: ui.adding, 'data-add-submit': true },
      ui.adding ? icon('loader_circle', 'spin') : icon('link'),
      ui.adding ? copyOf(appCopy).pairing : copyOf(appCopy).pairConnect,
    ),
  )
}

function rowFor(connection: ConnectionItem, compact: boolean) {
  const current = state?.currentId === connection.id
  const renaming = ui.renamingId === connection.id && !compact
  const confirming = ui.confirmDeleteId === connection.id
  const removing = ui.removing === connection.id
  const nameCell = renaming
    ? h(
        'form',
        {
          class: 'rename',
          onSubmit: (event) => {
            event.preventDefault()
            void api.rename(connection.id, renameInput.value).then((result) => {
              if (result.ok) setUi({ renamingId: null, renameError: null })
              else setUi({ renameError: result.error })
            })
          },
        },
        renameInput,
        h('button', { type: 'submit', class: 'button small primary' }, copyOf(appCopy).save),
        h(
          'button',
          {
            type: 'button',
            class: 'button small ghost',
            onClick: () => setUi({ renamingId: null, renameError: null }),
          },
          copyOf(appCopy).cancel,
        ),
      )
    : h(
        'div',
        { class: 'name' },
        h('span', { class: 'name-text', title: connection.name }, connection.name),
        current ? h('span', { class: 'badge success' }, copyOf(appCopy).current) : null,
      )
  const status =
    renaming && ui.renameError
      ? h('div', { class: 'status error', role: 'alert' }, ui.renameError)
      : ui.rowError?.id === connection.id
        ? h('div', { class: 'status error', role: 'alert' }, ui.rowError.text)
        : connection.lastError
          ? h(
              'div',
              { class: 'status error' },
              copyOf(appCopy).errorSince(connection.lastError, when(connection.lastConnectedAt)),
            )
          : h('div', { class: 'status' }, copyOf(appCopy).lastConnected(when(connection.lastConnectedAt)))
  const actions = compact
    ? [h('button', { class: 'button small', onClick: () => void api.open(connection.id) }, copyOf(appCopy).switchTo)]
    : renaming
      ? []
      : confirming
        ? [
            h(
              'button',
              { class: 'button small ghost', disabled: removing, onClick: () => setUi({ confirmDeleteId: null }) },
              copyOf(appCopy).cancel,
            ),
            h(
              'button',
              {
                class: 'button small danger-solid',
                disabled: removing,
                'data-confirm-delete': true,
                onClick: () => {
                  setUi({ removing: connection.id })
                  void api.remove(connection.id).then((result) => {
                    setUi({
                      removing: null,
                      confirmDeleteId: null,
                      rowError: result.ok ? null : { id: connection.id, text: result.error },
                    })
                  })
                },
              },
              removing ? copyOf(appCopy).revoking : copyOf(appCopy).removeRevoke,
            ),
          ]
        : [
            h(
              'button',
              {
                class: 'button small primary',
                'data-open': connection.id,
                onClick: () => void api.open(connection.id),
              },
              current ? copyOf(appCopy).backToConsole : copyOf(appCopy).open,
            ),
            h(
              'button',
              {
                class: 'button small ghost',
                onClick: () => {
                  renameInput.value = connection.name
                  setUi({ renamingId: connection.id, renameError: null, confirmDeleteId: null })
                  renameInput.focus()
                  renameInput.select()
                },
              },
              copyOf(appCopy).rename,
            ),
            h(
              'button',
              {
                class: 'button small ghost danger',
                onClick: () => setUi({ confirmDeleteId: connection.id, renamingId: null }),
              },
              copyOf(appCopy).remove,
            ),
          ]
  return h(
    'li',
    { class: `row${current && !compact ? ' current' : ''}`, 'data-connection': connection.id },
    nameCell,
    h(
      'div',
      { class: 'address' },
      h('span', { class: 'badge' }, connection.kindName),
      h('code', { title: connection.origin }, connection.origin),
    ),
    compact ? null : status,
    h('div', { class: 'actions' }, ...actions),
  )
}

function alerts() {
  if (!state) return []
  const items: HTMLElement[] = []
  if (state.notice) {
    items.push(h('div', { class: 'alert info', role: 'status', 'data-notice': true }, icon('info'), state.notice))
  }
  if (state.keyring === 'weak') {
    items.push(
      h(
        'div',
        { class: 'alert warning', 'data-keyring': 'weak' },
        icon('triangle_alert'),
        copyOf(appCopy).basicStorage,
      ),
    )
  }
  if (state.keyring === 'none') {
    items.push(
      h(
        'div',
        { class: 'alert warning', 'data-keyring': 'none' },
        icon('triangle_alert'),
        copyOf(appCopy).noEncryption,
      ),
    )
  }
  return items
}

function topbar() {
  return h(
    'header',
    { class: 'topbar' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, icon('laptop')), 'DFS Console'),
    h('span', { class: 'badge' }, copyOf(appCopy).client),
    h('div', { class: 'spacer' }),
    state && state.view.kind !== 'list'
      ? h(
          'button',
          { class: 'button small ghost', onClick: () => void api.showList() },
          icon('list'),
          copyOf(appCopy).connections,
        )
      : null,
  )
}

function footer() {
  return h(
    'footer',
    { class: 'footer' },
    h('span', {}, copyOf(appCopy).clientNote),
    h(
      'button',
      { class: 'link-button', 'data-switch-host': true, onClick: () => void api.switchToHost() },
      copyOf(appCopy).runHere,
    ),
    h('span', { class: 'spacer' }),
    h('span', {}, copyOf(appCopy).version(state?.version ?? '')),
  )
}

function listView() {
  const connections = state?.connections ?? []
  const list = connections.length
    ? h('ul', { class: 'rows' }, ...connections.map((connection) => rowFor(connection, false)))
    : h(
        'div',
        { class: 'empty' },
        h('span', { class: 'empty-icon' }, icon('server')),
        h('h2', {}, copyOf(appCopy).emptyTitle),
        h('p', {}, copyOf(appCopy).emptyBody),
      )
  return h(
    'main',
    { class: 'content' },
    ...alerts(),
    h(
      'div',
      { class: 'layout' },
      h(
        'section',
        { class: 'panel', 'aria-label': copyOf(appCopy).consoles },
        h(
          'div',
          { class: 'panel-head' },
          copyOf(appCopy).consoles,
          h('span', { class: 'count' }, copyOf(appCopy).consoleCount(connections.length)),
        ),
        h('div', { class: 'panel-body' }, list),
      ),
      h(
        'section',
        { class: 'panel side', 'aria-label': copyOf(appCopy).addConsole },
        h('div', { class: 'panel-head' }, icon('plus'), copyOf(appCopy).addConsole),
        h('div', { class: 'panel-body padded' }, addForm()),
      ),
    ),
  )
}

function others(currentId: string) {
  const rest = (state?.connections ?? []).filter((connection) => connection.id !== currentId)
  if (!rest.length) return null
  return h(
    'section',
    { class: 'panel others', 'aria-label': copyOf(appCopy).otherConsoles },
    h('div', { class: 'panel-head' }, copyOf(appCopy).switchConsole),
    h('div', { class: 'panel-body' }, h('ul', { class: 'rows' }, ...rest.map((item) => rowFor(item, true)))),
  )
}

function centered(...children: Child[]) {
  return h('main', { class: 'content center' }, h('div', { class: 'state' }, ...children))
}

function openView(id: string) {
  const connection = byId(id)
  return centered(
    h('span', { class: 'state-icon' }, icon('loader_circle', 'spin')),
    h('h1', {}, copyOf(appCopy).connecting(connection?.name ?? '')),
    h('p', { class: 'mono' }, connection?.origin ?? ''),
  )
}

function offlineView(id: string, error: string, retryAt: number | null) {
  const connection = byId(id)
  const seconds = retryAt ? Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)) : null
  return centered(
    h('span', { class: 'state-icon destructive' }, icon('wifi_off')),
    h('h1', { 'data-offline': id }, copyOf(appCopy).cantReach(connection?.name ?? '')),
    h('p', { class: 'mono' }, connection?.origin ?? ''),
    h('p', { class: 'reason' }, error),
    h('p', {}, copyOf(appCopy).lastConnected(when(connection?.lastConnectedAt ?? null))),
    seconds !== null
      ? h('p', { 'data-retry-in': true }, seconds ? copyOf(appCopy).retryIn(seconds) : copyOf(appCopy).retrying)
      : null,
    h(
      'div',
      { class: 'state-buttons' },
      h(
        'button',
        { class: 'button primary', onClick: () => void api.retry() },
        icon('refresh_cw'),
        copyOf(appCopy).retry,
      ),
      h('button', { class: 'button', onClick: () => void api.showList() }, copyOf(appCopy).connections),
    ),
    others(id),
  )
}

function revokedView(id: string) {
  const connection = byId(id)
  return centered(
    h('span', { class: 'state-icon destructive' }, icon('lock_keyhole')),
    h('h1', { 'data-revoked': id }, copyOf(appCopy).revokedTitle(connection?.name ?? '')),
    h('p', { class: 'mono' }, connection?.origin ?? ''),
    h('p', {}, copyOf(appCopy).revokedBody),
    h(
      'div',
      { class: 'state-buttons' },
      h(
        'button',
        {
          class: 'button primary',
          onClick: () => {
            addressInput.value = connection?.origin ?? ''
            codeInput.value = ''
            ui.tab = 'code'
            ui.addError = null
            void api.showList().then(() => codeInput.focus())
          },
        },
        icon('key_round'),
        copyOf(appCopy).repair,
      ),
      h('button', { class: 'button', onClick: () => void api.showList() }, copyOf(appCopy).connections),
    ),
    others(id),
  )
}

function chooseView() {
  const choice = (
    mode: 'host' | 'client',
    iconName: IconName,
    title: string,
    text: string,
    points: string[],
    label: string,
  ) =>
    h(
      'section',
      { class: 'choice', 'data-choice': mode },
      h('span', { class: 'choice-icon' }, icon(iconName)),
      h('h2', {}, title),
      h('p', {}, text),
      h('ul', {}, ...points.map((point) => h('li', {}, point))),
      h(
        'button',
        { class: `button${mode === 'client' ? '' : ' primary'}`, onClick: () => void api.choose(mode) },
        label,
        icon('arrow_right'),
      ),
    )
  return h(
    'main',
    { class: 'content center' },
    h(
      'div',
      { class: 'choose' },
      h(
        'div',
        { class: 'choose-head' },
        h('h1', {}, copyOf(appCopy).chooseTitle),
        h('p', {}, copyOf(appCopy).chooseBody),
      ),
      h(
        'div',
        { class: 'choices' },
        choice(
          'host',
          'server',
          copyOf(appCopy).hostTitle,
          copyOf(appCopy).hostBody,
          [copyOf(appCopy).hostPoint1, copyOf(appCopy).hostPoint2],
          copyOf(appCopy).beHost,
        ),
        choice(
          'client',
          'laptop',
          copyOf(appCopy).clientTitle,
          copyOf(appCopy).clientBody,
          [copyOf(appCopy).clientPoint1, copyOf(appCopy).clientPoint2],
          copyOf(appCopy).beClient,
        ),
      ),
      h('p', { class: 'choose-foot' }, copyOf(appCopy).changeLater),
    ),
  )
}

let ticker: number | null = null

function render() {
  if (!state) return
  setAmbientLanguage(state.language)
  document.documentElement.lang = state.language === 'en' ? 'en' : 'zh-CN'
  addressInput.placeholder = copyOf(appCopy).addressPlaceholder
  renameInput.setAttribute('aria-label', copyOf(appCopy).newName)
  const view = state.view
  const focused = document.activeElement
  const body =
    view.kind === 'choose'
      ? chooseView()
      : view.kind === 'open'
        ? openView(view.id)
        : view.kind === 'offline'
          ? offlineView(view.id, view.error, view.retryAt)
          : view.kind === 'revoked'
            ? revokedView(view.id)
            : listView()
  root.replaceChildren(...(view.kind === 'choose' ? [body] : [topbar(), body, footer()]))
  root.setAttribute('aria-busy', 'false')
  root.dataset.view = view.kind
  if (focused instanceof HTMLInputElement && focused.isConnected) focused.focus()
  if (view.kind === 'offline' && ticker === null) ticker = window.setInterval(render, 1000)
  if (view.kind !== 'offline' && ticker !== null) {
    window.clearInterval(ticker)
    ticker = null
  }
}

api.onState((next) => {
  state = next
  render()
})
void api.state().then((initial) => {
  state = initial
  render()
})
