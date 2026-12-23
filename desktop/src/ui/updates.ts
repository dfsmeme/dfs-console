import { copyOf } from '@dfs/contracts'
import type { UpdateMode, UpdateState } from '@dfs/contracts/desktop'
import type { DesktopClientApi } from '../client/ui-state.ts'
import { appCopy } from '../copy/ui/app.ts'
import { h, icon } from './dom.ts'

function statusText(update: UpdateState) {
  const copy = copyOf(appCopy)
  const version = update.release ? `v${update.release.version}` : ''
  if (update.status === 'checking') return copy.updChecking
  if (update.status === 'downloading') {
    const total = update.progress?.total ?? 0
    const percent = total ? Math.floor(((update.progress?.received ?? 0) / total) * 100) : 0
    return copy.updDownloading(version, percent)
  }
  if (update.status === 'ready') {
    if (update.confirm) return copy.updConfirm(version)
    return update.onQuit ? copy.updOnQuit(version) : copy.updReady(version)
  }
  if (update.status === 'available') return copy.updAvailable(version)
  if (update.status === 'error') return update.error ?? copy.updAvailable(version)
  if (update.status === 'none') return copy.updLatest
  return copy.updNotChecked
}

function outcomeText(update: UpdateState) {
  const outcome = update.outcome
  if (!outcome) return null
  const copy = copyOf(appCopy)
  if (outcome.kind === 'installed') return { warn: false, text: copy.updInstalled(outcome.from, outcome.to) }
  if (outcome.kind === 'rolled-back')
    return { warn: true, text: copy.updRolledBack(outcome.to, outcome.from, outcome.reason ?? '') }
  if (outcome.kind === 'not-installed')
    return { warn: true, text: copy.updNotInstalled(outcome.to, outcome.reason ?? '') }
  return { warn: true, text: copy.updKeptNew(outcome.to) }
}

function confirmTexts(update: UpdateState) {
  const confirm = update.confirm
  if (!confirm) return []
  const copy = copyOf(appCopy)
  const reason = {
    irreversible: copy.updWhyIrreversible,
    manual: copy.updWhyManual,
    permission: copy.updWhyPermission,
    folder: copy.updWhyFolder,
  }
  return [
    ...confirm.reasons.map((item) => reason[item]),
    ...confirm.notes,
    confirm.backups ? copy.updBackups(confirm.backups) : null,
    confirm.recovery ? copy.updRecovery(confirm.recovery) : null,
  ].filter((line): line is string => Boolean(line))
}

type Act = (run: () => Promise<void>) => void

function mainAction(update: UpdateState, api: DesktopClientApi, act: Act, acting: boolean, busy: boolean) {
  const copy = copyOf(appCopy)
  const button = (label: string, disabled: boolean, run: () => void, mark: string) =>
    h(
      'button',
      { type: 'button', class: 'button primary', 'data-key': 'main', disabled, [mark]: true, onclick: run },
      label,
    )
  if (update.status === 'ready' && update.install === 'restart')
    return button(
      update.confirm ? copy.updConfirmInstall : copy.updRestart,
      acting,
      () => act(() => api.updateInstall()),
      'data-local-install',
    )
  if (update.status === 'error' && update.retry)
    return button(copy.updRetry, busy, () => act(() => api.updateCheck()), 'data-local-retry')
  if (update.status === 'available' && update.install === 'restart' && update.mode === 'check')
    return button(copy.updDownload, busy, () => act(() => api.updateCheck()), 'data-local-download')
  if (update.release && update.install === 'download')
    return button(
      copy.updGoDownload,
      false,
      () => void api.openExternal(update.release?.url ?? ''),
      'data-local-open-download',
    )
  return null
}

function modeSelect(mode: UpdateMode, api: DesktopClientApi) {
  const copy = copyOf(appCopy)
  const option = (value: UpdateMode, label: string) => h('option', { value, selected: mode === value }, label)
  return h(
    'select',
    {
      class: 'input select',
      'aria-label': copy.updModeTitle,
      'data-key': 'mode',
      'data-local-mode': mode,
      onchange: (event) => void api.updateMode((event.currentTarget as HTMLSelectElement).value as UpdateMode),
    },
    option('auto', copy.updModeAuto),
    option('download', copy.updModeDownload),
    option('check', copy.updModeCheck),
  )
}

export function updatePanel(update: UpdateState, api: DesktopClientApi, act: Act, acting: boolean) {
  const copy = copyOf(appCopy)
  const outcome = outcomeText(update)
  const busy = acting || update.status === 'checking' || update.status === 'downloading'
  const lines = confirmTexts(update)
  return h(
    'section',
    { class: 'updates', 'aria-label': copy.updTitle, 'data-key': 'updates', 'data-local-updates': true },
    outcome &&
      h(
        'div',
        {
          class: `alert ${outcome.warn ? 'warning' : 'info'}`,
          'data-key': 'outcome',
          'data-local-outcome': update.outcome?.kind ?? '',
        },
        icon(outcome.warn ? 'triangle_alert' : 'info'),
        outcome.text,
      ),
    lines.length > 0 &&
      h(
        'div',
        { class: 'alert warning', 'data-key': 'confirm', 'data-local-confirm': true },
        icon('triangle_alert'),
        h('div', {}, ...lines.map((line) => h('p', {}, line))),
      ),
    h(
      'div',
      { class: 'update-row', 'data-key': 'row' },
      h(
        'div',
        { class: 'row-text', 'data-key': 'text' },
        h('div', { class: 'name' }, copy.updVersion(update.current)),
        h(
          'div',
          {
            class: `meta${update.status === 'error' ? ' error' : ''}`,
            role: 'status',
            'data-local-status': update.status,
          },
          statusText(update),
        ),
      ),
      h(
        'div',
        { class: 'actions', 'data-key': 'actions' },
        update.mode && modeSelect(update.mode, api),
        h(
          'button',
          {
            type: 'button',
            class: 'button',
            'data-key': 'check',
            'data-local-check': true,
            disabled: busy,
            onclick: () => act(() => api.updateCheck()),
          },
          copy.updCheck,
        ),
        mainAction(update, api, act, acting, busy),
      ),
    ),
  )
}
