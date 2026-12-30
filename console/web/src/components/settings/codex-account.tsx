import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { SegmentedControl, SegmentedControlItem } from '@dfs/ui/components/ui/segmented-control'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDownIcon, ExternalLinkIcon, XIcon } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { OpenAIIcon } from '@/components/chat/provider-icons'
import { api } from '@/lib/api'
import { focusSoon } from '@/lib/refocus'
import type {
  CodexAccountInfo,
  CodexAuthActionResponse,
  CodexAuthMethod,
  CodexAuthState,
  ProviderStatus,
} from '../../../../shared/api'
import { CODEX_USAGE_URL } from '../../../../shared/codex-auth'
import { codexAccountCopy } from '../../copy/components/settings/codex-account'
import { providerStatusCopy } from '../../copy/components/settings/provider-status'
import { useCopy } from '../../lib/language'
import { useActionError } from './agent-controls'
import { DraftInput } from './draft-input'
import { RedactedText } from './redacted-text'
import { SettingsRow, SettingsSection } from './settings-layout'
import { SoftButton } from './soft-button'

const LOGIN_PATH = '/api/providers/codex/login'
const SIGN_IN = '[data-codex-sign-in] button'
const API_KEY_INPUT = '[data-codex-api-key] input'

async function act(path: string, body?: unknown) {
  const result = await api<CodexAuthActionResponse>(path, { method: 'POST', body: body ?? {} })
  if (!result.ok) throw new Error(result.error)
  return result
}

function ContinueWithChatGPT({
  onClick,
  busy,
  className,
}: {
  onClick: () => void
  busy?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      data-oai-siwc-button
      onClick={busy ? undefined : onClick}
      aria-disabled={busy || undefined}
      className={cn(
        'inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-black px-4 font-medium text-sm text-white outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:cursor-default aria-disabled:opacity-60 dark:bg-white dark:text-black',
        className,
      )}
    >
      {busy ? <Spinner aria-hidden="true" className="size-4" /> : <OpenAIIcon className="size-4" />}
      Continue with ChatGPT
    </button>
  )
}

function ManageUsage() {
  return (
    <a
      href={CODEX_USAGE_URL}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-center gap-0.5 text-foreground underline-offset-4 hover:underline"
    >
      Manage usage
      <ExternalLinkIcon aria-hidden="true" className="size-3" />
    </a>
  )
}

function Message({ tone, children }: { tone: 'error' | 'warning' | 'muted'; children: ReactNode }) {
  return (
    <p
      aria-live="polite"
      className={cn(
        'text-xs leading-snug [overflow-wrap:anywhere]',
        tone === 'error' && 'text-destructive-foreground',
        tone === 'warning' && 'text-warning-foreground',
        tone === 'muted' && 'text-muted-foreground',
      )}
    >
      {children}
    </p>
  )
}

function useAction() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useActionError()
  const [warning, setWarning] = useState<string | null>(null)
  const run = async (key: string, task: () => Promise<CodexAuthActionResponse | undefined>) => {
    setBusy(key)
    setError(null)
    setWarning(null)
    try {
      const result = await task()
      if (result?.ok && result.warning) setWarning(result.warning)
      return true
    } catch (caught) {
      setError((caught as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }
  return { busy, error, warning, run }
}

async function signIn(clientId?: string) {
  const result = await act(LOGIN_PATH, clientId ? { clientId } : {})
  if (result.url) window.open(result.url, '_blank', 'noopener,noreferrer')
  return result
}

type Landing = RefObject<string | null>

function AccountRow({
  account,
  method,
  neighbor,
  action,
  landing,
}: {
  account: CodexAccountInfo
  method: CodexAuthMethod | null
  neighbor: string | null
  action: ReturnType<typeof useAction>
  landing: Landing
}) {
  const copy = useCopy(codexAccountCopy)

  const [confirming, setConfirming] = useState(false)
  const state = !account.signedIn
    ? copy.signedOut
    : !account.planUsage
      ? copy.noPlan
      : account.active && method !== 'apiKey'
        ? copy.inUse
        : copy.signedInIdle
  const key = account.clientId
  const deleting = action.busy === `delete:${key}`
  const remove = async () => {
    landing.current = neighbor ? `[data-codex-account="${CSS.escape(neighbor)}"] [data-delete]` : SIGN_IN
    if (await action.run(`delete:${key}`, () => act(`/api/providers/codex/accounts/${encodeURIComponent(key)}/delete`)))
      return
    landing.current = null
    setConfirming(false)
  }
  return (
    <SettingsRow
      data-codex-account={key}
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          <OpenAIIcon className="size-3.5 shrink-0 text-foreground/80" />
          {account.email ? (
            <RedactedText
              value={account.email}
              label={copy.toggleEmail}
              className="max-w-full truncate aria-pressed:whitespace-normal aria-pressed:break-all aria-pressed:text-start"
            />
          ) : (
            <span>{copy.chatgptAccount}</span>
          )}
          {account.plan ? <Badge variant="outline">{account.plan}</Badge> : null}
        </span>
      }
      status={
        <span className={cn(account.active && method !== 'apiKey' && account.signedIn && 'text-foreground')}>
          {state}
        </span>
      }
      control={
        <span className="flex flex-wrap items-center justify-end gap-1.5">
          {account.signedIn && account.active ? (
            <SoftButton
              size="sm"
              variant="outline"
              busy={action.busy === `logout:${key}`}
              onClick={() => void action.run(`logout:${key}`, () => act('/api/providers/codex/logout'))}
            >
              {copy.signOut}
            </SoftButton>
          ) : (
            <SoftButton
              size="sm"
              variant="outline"
              busy={action.busy === `login:${key}`}
              onClick={() => void action.run(`login:${key}`, () => signIn(account.clientId))}
            >
              {account.signedIn ? copy.useAccount : copy.signInAgain}
            </SoftButton>
          )}
          <SoftButton
            size="sm"
            variant={confirming || deleting ? 'destructive-outline' : 'ghost'}
            busy={deleting}
            data-delete
            onClick={() => (confirming ? void remove() : setConfirming(true))}
            onBlur={() => setConfirming(false)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setConfirming(false)
            }}
          >
            {confirming || deleting ? copy.confirmDelete : copy.delete}
          </SoftButton>
        </span>
      }
    />
  )
}

function ApiKeyRow({
  saved,
  action,
  landing,
}: {
  saved: boolean
  action: ReturnType<typeof useAction>
  landing: Landing
}) {
  const copy = useCopy(codexAccountCopy)

  const [round, setRound] = useState(0)
  return (
    <SettingsRow
      data-codex-api-key
      title="OpenAI API key"
      description={copy.apiKeyDesc}
      control={
        <div className="flex w-full min-w-0 items-center gap-1.5 @min-[32rem]/settings-row:w-72">
          <DraftInput
            key={round}
            type="password"
            autoComplete="off"
            spellCheck={false}
            className={cn(
              'min-w-0 flex-1 font-mono text-xs sm:text-xs',
              saved && '[&_input]:placeholder:text-success-foreground',
            )}
            value=""
            onCommit={(value) => {
              const apiKey = value.trim()
              if (!apiKey) return
              void action
                .run('apiKey', async () => {
                  const result = await act('/api/providers/codex/api-key', { apiKey })
                  setRound((value) => value + 1)
                  return result
                })
                .then(() => focusSoon(() => document.querySelector<HTMLElement>(API_KEY_INPUT)))
            }}
            disabled={action.busy === 'apiKey'}
            placeholder={saved ? copy.savedReplace : 'sk-…'}
            aria-label="OpenAI API key"
          />
          {saved ? (
            <SoftButton
              size="icon"
              variant="ghost"
              className="shrink-0 text-muted-foreground hover:text-destructive-foreground"
              inactive={action.busy === 'apiKeyDelete'}
              onClick={() => {
                landing.current = API_KEY_INPUT
                void action.run('apiKeyDelete', () => act('/api/providers/codex/api-key/delete'))
              }}
              aria-label={copy.deleteKey}
              title={copy.deleteKey}
            >
              <XIcon />
            </SoftButton>
          ) : null}
        </div>
      }
    />
  )
}

function MethodRow({ method, action }: { method: CodexAuthMethod | null; action: ReturnType<typeof useAction> }) {
  const copy = useCopy(codexAccountCopy)

  const options: { value: CodexAuthMethod; label: string }[] = [
    { value: 'chatgpt', label: copy.chatgptPlan },
    { value: 'apiKey', label: 'API key' },
  ]
  return (
    <SettingsRow
      title={copy.whichOne}
      description={copy.whichOneDesc}
      control={
        <SegmentedControl size="sm" aria-label={copy.method}>
          {options.map((option) => (
            <SegmentedControlItem
              key={option.value}
              aria-pressed={method === option.value}
              data-pressed={method === option.value ? '' : undefined}
              onClick={() => {
                if (method === option.value) return
                void action.run('method', () => act('/api/providers/codex/method', { method: option.value }))
              }}
            >
              {option.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      }
    />
  )
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

export function onHostBrowser(hostname: string) {
  return LOOPBACK.has(hostname)
}

function PasteRow() {
  const copy = useCopy(codexAccountCopy)
  const action = useAction()
  const [text, setText] = useState('')
  const submit = () => {
    const url = text.trim()
    if (!url) return
    void action.run('paste', async () => {
      const result = await act(`${LOGIN_PATH}/paste`, { url })
      setText('')
      return result
    })
  }
  return (
    <SettingsRow
      data-codex-paste
      title={copy.pasteTitle}
      description={copy.pasteHint}
      status={
        action.error ? (
          <Message tone="error">
            <ErrorText text={action.error} />
          </Message>
        ) : null
      }
      control={
        <form
          className="flex w-full min-w-0 items-center gap-1.5 @min-[32rem]/settings-row:w-80"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Input
            className="min-w-0 flex-1 font-mono text-xs sm:text-xs"
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="http://127.0.0.1:…/auth/callback?…"
            aria-label={copy.pasteLabel}
            disabled={action.busy === 'paste'}
          />
          <Button type="submit" size="sm" loading={action.busy === 'paste'} disabled={!text.trim()}>
            {copy.pasteDone}
          </Button>
        </form>
      }
    />
  )
}

function LocalSignInRow({ local, enabled }: { local: NonNullable<ProviderStatus['codexLocal']>; enabled: boolean }) {
  const { selected, status } = local
  const state = useCopy(providerStatusCopy)
  const copy = useCopy(codexAccountCopy)
  const action = useAction()
  function localState() {
    if (!enabled) return state.disabled
    if (!status) return copy.checkLocal
    if (!status.installed) return state.notInstalled
    if (status.preparing) return state.preparing
    if (status.problem) return state.needsAction
    if (status.loggedIn === null) return copy.checkLocal
    if (!status.loggedIn) return state.signedOut
    return status.account?.plan ? state.signedInPlan(status.account.plan) : state.signedIn
  }
  return (
    <SettingsRow
      title={
        <span className="flex flex-wrap items-center gap-2">
          {copy.localProjects}
          {selected ? (
            <Badge
              variant="outline"
              className="h-auto max-w-full whitespace-normal wrap-anywhere sm:h-auto"
              aria-live="polite"
            >
              {localState()}
            </Badge>
          ) : null}
        </span>
      }
      description={copy.scope}
      status={
        <>
          {selected ? (
            <>
              {!enabled ? (
                <Message tone="muted">{copy.enable}</Message>
              ) : !status?.preparing && (status?.problem || !status?.loggedIn) ? (
                <Message tone="warning">{status?.problem ? copy.seeStatus : copy.retry}</Message>
              ) : null}
              <p>{copy.localHint}</p>
            </>
          ) : null}
          {action.error ? (
            <Message tone="error">
              <ErrorText text={action.error} />
            </Message>
          ) : null}
          {action.warning ? <Message tone="warning">{action.warning}</Message> : null}
          {action.busy === 'source' ? <Message tone="muted">{copy.switching}</Message> : null}
        </>
      }
      control={
        <SegmentedControl size="sm" aria-label={copy.localProjects}>
          {[false, true].map((option) => (
            <SegmentedControlItem
              key={String(option)}
              aria-pressed={selected === option}
              data-pressed={selected === option ? '' : undefined}
              aria-disabled={!!action.busy}
              className="text-muted-foreground"
              onClick={() => {
                if (action.busy || selected === option) return
                void action.run('source', () => act('/api/providers/codex/local-login', { selected: option }))
              }}
            >
              {option ? copy.localSignIn : copy.consoleSignIn}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      }
    />
  )
}

function ConsoleSignInRows({ auth, localSelected }: { auth: CodexAuthState; localSelected?: boolean }) {
  const id = useId()
  const [managing, setManaging] = useState(false)
  const copy = useCopy(codexAccountCopy)
  const action = useAction()
  const pending = auth.pending
  const landing = useRef<string | null>(null)
  const shape = JSON.stringify([auth.accounts.map((account) => account.clientId), !!pending, auth.apiKey])
  useEffect(() => {
    const selector = landing.current
    if (!shape || !selector) return
    landing.current = null
    focusSoon(() => document.querySelector<HTMLElement>(selector))
  }, [shape])
  const signInAction = (key: string, task: () => Promise<CodexAuthActionResponse>) => {
    landing.current = SIGN_IN
    void action.run(key, task)
  }
  const remote = !onHostBrowser(window.location.hostname)
  const active = auth.accounts.find((account) => account.active)
  const hasPlanAccount = auth.accounts.some((account) => account.signedIn && account.planUsage)
  function summary() {
    if (auth.method === 'apiKey') return auth.apiKey ? copy.savedKey : copy.unconfigured
    if (active?.signedIn) return active.planUsage ? copy.chatgptPlan : copy.noPlan
    return auth.method === 'chatgpt' ? copy.needsLogin : copy.unconfigured
  }
  const required =
    !localSelected ||
    pending ||
    auth.error ||
    (auth.notice && auth.method === 'chatgpt') ||
    action.error ||
    action.warning ||
    action.busy
  const expanded = !!required || managing
  return (
    <>
      <SettingsRow
        className={cn(!expanded && 'border-b-0')}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {copy.consoleSignIn}
            <Badge
              variant="outline"
              className="h-auto max-w-full whitespace-normal wrap-anywhere sm:h-auto"
              aria-live="polite"
            >
              {summary()}
            </Badge>
          </span>
        }
        description={
          <>
            {localSelected !== undefined ? <>{localSelected ? copy.remoteScope : copy.allScope} · </> : null}
            {copy.noImages}
          </>
        }
        control={
          localSelected && !required ? (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              aria-controls={id}
              onClick={() => setManaging(!managing)}
            >
              {expanded ? copy.collapse : copy.manage}
              <ChevronDownIcon className={cn(expanded && 'rotate-180')} />
            </Button>
          ) : null
        }
      />
      <div id={id} hidden={!expanded} className="divide-y divide-border/70">
        <SettingsRow
          data-codex-sign-in
          title="ChatGPT"
          description={
            <>
              {copy.planDesc}
              {' · '}
              <ManageUsage />
            </>
          }
          status={
            <>
              {pending ? (
                <Message tone="muted">
                  {remote ? copy.authRemote : copy.authOpened}{' '}
                  <a
                    href={pending.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-foreground underline underline-offset-4"
                  >
                    {copy.reopen}
                  </a>
                </Message>
              ) : null}
              {auth.error ? (
                <Message tone="error">
                  <ErrorText text={auth.error} />
                </Message>
              ) : null}
              {auth.notice && auth.method === 'chatgpt' ? (
                <Message tone="warning">
                  <ErrorText text={auth.notice} />
                </Message>
              ) : null}
            </>
          }
          control={
            pending ? (
              <SoftButton
                size="sm"
                variant="outline"
                inactive={action.busy === 'cancel'}
                onClick={() => signInAction('cancel', () => act(`${LOGIN_PATH}/cancel`))}
              >
                <Spinner aria-hidden="true" />
                {copy.cancelSignIn}
              </SoftButton>
            ) : (
              <ContinueWithChatGPT
                busy={action.busy === 'login'}
                onClick={() => signInAction('login', () => signIn())}
              />
            )
          }
        />
        {pending && remote ? <PasteRow /> : null}
        {auth.accounts.map((account, index) => (
          <AccountRow
            key={account.clientId}
            account={account}
            method={auth.method}
            neighbor={(auth.accounts[index + 1] ?? auth.accounts[index - 1])?.clientId ?? null}
            action={action}
            landing={landing}
          />
        ))}
        <ApiKeyRow saved={auth.apiKey} action={action} landing={landing} />
        {auth.apiKey && hasPlanAccount ? <MethodRow method={auth.method} action={action} /> : null}
        {action.error || action.warning ? (
          <div className="px-4 pb-3">
            {action.error ? (
              <Message tone="error">
                <ErrorText text={action.error} />
              </Message>
            ) : null}
            {action.warning ? <Message tone="warning">{action.warning}</Message> : null}
          </div>
        ) : null}
      </div>
    </>
  )
}

export function CodexAccountSection({
  auth,
  local,
  enabled,
}: {
  auth: CodexAuthState | undefined
  local?: ProviderStatus['codexLocal']
  enabled: boolean
}) {
  const copy = useCopy(codexAccountCopy)

  if (!auth && !local) return null
  return (
    <SettingsSection title={copy.signIn} data-codex-auth>
      {local ? <LocalSignInRow local={local} enabled={enabled} /> : null}
      {auth ? <ConsoleSignInRows auth={auth} localSelected={local?.selected} /> : null}
    </SettingsSection>
  )
}
