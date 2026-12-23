import { localized } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { ChevronDown, KeyRound, Link2, ShieldCheck } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { formatDate } from '@/lib/format'
import { ADDRESS_LABELS, STATE_LABELS } from '@/lib/pairing'
import { type PeerAddress, peerAddresses, useReachability } from '@/lib/reachability'
import { confirmGrantee, connectToConsole, createInvite, forgetGrantee } from '@/lib/remote'
import { Link } from '@/lib/router'
import { settingsPath } from '@/lib/settings-sections'
import { useArmedConfirm } from '@/lib/use-armed-confirm'
import type { RemoteGrantorView, RemoteInviteResponse, RemotePeerView, RemoteView } from '../../../../shared/api'
import { remoteSettingsCopy } from '../../copy/components/settings/remote-settings'
import { useCopy } from '../../lib/language'
import { CopyButton } from './copy-button'
import { SettingsRow, SettingsSection } from './settings-layout'

export function useAction() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    setError(null)
    work()
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(null))
  }
  return { busy, error, run }
}

export function ConfirmButton({
  label,
  name,
  confirmLabel,
  quiet = false,
  busy,
  onConfirm,
  ...data
}: {
  label: string
  name?: string
  confirmLabel: string
  quiet?: boolean
  busy: boolean
  onConfirm: () => void
} & Record<`data-${string}`, string>) {
  const confirm = useArmedConfirm<HTMLButtonElement>(busy)
  return (
    <BusyButton
      ref={confirm.ref}
      variant={quiet && !confirm.armed ? 'ghost' : 'destructive-outline'}
      size="sm"
      loading={busy}
      aria-label={name && !confirm.armed ? `${label} ${name}` : undefined}
      onClick={confirm.armed ? onConfirm : confirm.arm}
      {...data}
    >
      <span className="tabular-nums">{confirm.armed ? confirm.label(confirmLabel) : label}</span>
    </BusyButton>
  )
}

function PeerStatus({ peer }: { peer: RemotePeerView }) {
  const copy = useCopy(remoteSettingsCopy)
  if (!peer.confirmed)
    return (
      <Badge variant="warning" className="h-auto whitespace-normal sm:h-auto" data-remote-peer-status="unconfirmed">
        {peer.adding ? copy.addingPeer : peer.problem ? copy.incomplete : copy.waitingConfirm}
      </Badge>
    )
  return (
    <span
      className="inline-flex flex-wrap items-center gap-2"
      data-remote-peer-status={peer.online ? 'online' : 'offline'}
    >
      <Badge variant={peer.online ? 'success' : 'outline'}>{peer.online ? copy.online : copy.offline}</Badge>
      <span>{peer.lastSeenAt ? copy.lastSeen(formatDate(peer.lastSeenAt)) : peer.online ? null : copy.neverSeen}</span>
    </span>
  )
}

function Fingerprint({ value }: { value: string }) {
  return (
    <span className="font-mono text-foreground text-xs tracking-wide" data-remote-fingerprint>
      {value}
    </span>
  )
}

function PeerRow({
  peer,
  onForget,
  children,
}: {
  peer: RemotePeerView
  onForget: () => Promise<unknown>
  children?: ReactNode
}) {
  const copy = useCopy(remoteSettingsCopy)
  const action = useAction()
  const dialAddress = peer.address?.startsWith('http') ? peer.address : null
  const address = dialAddress ?? (peer.address ? copy.incomingFrom(peer.address) : copy.incoming)
  return (
    <Collapsible>
      <SettingsRow
        data-remote-peer={peer.id}
        title={<span className="break-all">{peer.name}</span>}
        description={
          <>
            <span className="block break-all">{address}</span>
            {copy.fingerprint} <Fingerprint value={peer.fingerprint} />
          </>
        }
        status={
          <div className="flex flex-col items-start gap-1">
            <PeerStatus peer={peer} />
            {peer.problem ? <ErrorText text={peer.problem} /> : null}
            {!peer.adding && !peer.online && peer.lastSeenAt === null && (peer.confirmed || !peer.problem) ? (
              <details>
                <summary className="cursor-pointer">{copy.setupHelp}</summary>
                {copy.restartSetup}
              </details>
            ) : null}
            {action.error ? <ErrorText text={action.error} /> : null}
          </div>
        }
        control={
          <span className="flex flex-wrap items-center justify-end gap-2">
            {!peer.confirmed ? (
              <BusyButton
                size="sm"
                disabled={peer.adding || Boolean(peer.problem)}
                loading={action.busy === 'confirm'}
                onClick={() => action.run('confirm', () => confirmGrantee(peer.id))}
                data-remote-confirm
              >
                <ShieldCheck aria-hidden="true" />
                {copy.sameFingerprint}
              </BusyButton>
            ) : null}
            {peer.confirmed && !peer.online && dialAddress ? (
              <BusyButton
                size="sm"
                variant="outline"
                loading={action.busy === 'retry'}
                onClick={() => action.run('retry', () => confirmGrantee(peer.id))}
                data-remote-retry
              >
                {copy.retry}
              </BusyButton>
            ) : null}
            {children ? (
              <CollapsibleTrigger render={<Button size="sm" variant="outline" data-remote-grants-toggle />}>
                {copy.grantTitle}
                <ChevronDown className="in-aria-expanded:rotate-180" aria-hidden="true" />
              </CollapsibleTrigger>
            ) : null}
            <ConfirmButton
              label={peer.confirmed || peer.problem ? copy.remove : copy.notThis}
              confirmLabel={copy.confirmRemove}
              busy={action.busy === 'forget'}
              onConfirm={() => action.run('forget', onForget)}
              data-remote-forget=""
            />
          </span>
        }
      >
        {children ? (
          <CollapsiblePanel>
            <p className="mt-3 text-muted-foreground text-xs">{copy.granteesDescription}</p>
            {children}
          </CollapsiblePanel>
        ) : null}
      </SettingsRow>
    </Collapsible>
  )
}

function PeerAddressRow({ entry }: { entry: PeerAddress }) {
  const copy = useCopy(remoteSettingsCopy)
  const label =
    entry.kind === 'tailnet'
      ? copy.tailscaleHttps
      : entry.kind === 'lan'
        ? copy.lan
        : localized(ADDRESS_LABELS[entry.kind])
  const usable = entry.problem === null
  return (
    <div data-peer-address={entry.kind} data-peer-address-usable={usable}>
      <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-xs">{label}</span>
        {entry.urls.map((url) => (
          <span key={url} className="break-all font-mono text-xs">
            {url}
          </span>
        ))}
        {entry.state ? (
          <Badge variant={usable ? 'success' : 'secondary'}>
            {entry.state === 'unusable' ? copy.unusable : localized(STATE_LABELS[entry.state])}
          </Badge>
        ) : null}
        {usable || entry.kind === 'local'
          ? entry.urls.map((url) => <CopyButton key={url} text={url} label={copy.copyAddress(label)} />)
          : null}
      </div>
      {entry.problem ? (
        <div className="break-keep wrap-break-word max-w-2xl text-muted-foreground text-xs">
          <ErrorText text={entry.problem} />
        </div>
      ) : null}
    </div>
  )
}

function InviteRow() {
  const copy = useCopy(remoteSettingsCopy)
  const action = useAction()
  const [invite, setInvite] = useState<RemoteInviteResponse | null>(null)
  const { found, error: addressError } = useReachability()
  const { addresses, reachable } = peerAddresses(found?.addresses ?? [])
  const stuck = found !== null && !reachable
  useEffect(() => {
    if (!invite) return
    const timer = setTimeout(() => setInvite(null), Math.max(0, invite.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [invite])
  return (
    <SettingsRow
      title={copy.invite}
      description={stuck ? undefined : copy.inviteDescription}
      status={
        stuck || action.error ? (
          <>
            {stuck ? (
              <p className="max-w-2xl text-warning-foreground" data-peer-unreachable>
                {copy.noUsableAddress}
              </p>
            ) : null}
            {action.error ? <ErrorText text={action.error} /> : null}
          </>
        ) : undefined
      }
      control={
        <BusyButton
          variant="outline"
          size="sm"
          loading={action.busy === 'invite'}
          onClick={() => action.run('invite', async () => setInvite(await createInvite()))}
          data-remote-make-code
        >
          <KeyRound aria-hidden="true" />
          {copy.makeCode}
        </BusyButton>
      }
    >
      <dl
        className="mt-3 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]"
        data-remote-invite={invite ? '' : undefined}
      >
        {invite ? (
          <>
            <dt className="text-muted-foreground">{copy.codeTitle}</dt>
            <dd className="font-mono font-semibold tracking-wider" data-remote-code>
              {invite.code.match(/.{1,4}/g)?.join('-')}
              <span className="ms-2 font-normal font-sans text-muted-foreground text-xs tracking-normal">
                {copy.codeExpires(formatDate(invite.expiresAt))}
              </span>
            </dd>
          </>
        ) : null}
        {found || addressError ? (
          <>
            <dt className="text-muted-foreground sm:pt-1">{copy.addressTitle}</dt>
            <dd className="min-w-0 space-y-2">
              {addresses.map((entry) => (
                <PeerAddressRow key={`${entry.kind}:${entry.urls.join()}`} entry={entry} />
              ))}
              {addressError ? <ErrorText text={addressError} /> : null}
              <Link
                to={settingsPath('devices')}
                className="inline-block text-muted-foreground text-xs underline underline-offset-4 hover:text-foreground"
                data-peer-address-settings
              >
                {copy.addressSettings}
              </Link>
            </dd>
          </>
        ) : null}
        {invite ? (
          <>
            <dt className="text-muted-foreground">{copy.fingerprint}</dt>
            <dd>
              <Fingerprint value={invite.identity.fingerprint} />
            </dd>
          </>
        ) : null}
      </dl>
    </SettingsRow>
  )
}

function ConnectRow() {
  const copy = useCopy(remoteSettingsCopy)
  const action = useAction()
  const [address, setAddress] = useState('')
  const [code, setCode] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const submit = () => {
    if (action.busy || !address.trim() || !code.trim()) return
    action.run('connect', async () => {
      setDone(null)
      const result = await connectToConsole(address.trim(), code.trim())
      if (!result.ok) throw new Error(result.error ?? '')
      setCode('')
      setDone(result.peer?.confirmed ? copy.alreadyAdded : copy.connected)
    })
  }
  return (
    <SettingsRow
      title={copy.connectTitle}
      description={copy.trustedAddress}
      status={
        action.error ? (
          <ErrorText text={action.error} />
        ) : done ? (
          <span className="text-success-foreground" data-remote-connected>
            {done}
          </span>
        ) : undefined
      }
    >
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Label className="flex min-w-[min(100%,15rem)] flex-1 flex-col items-start gap-1 text-xs">
          {copy.addressLabel}
          <Input
            className="font-mono text-xs sm:text-xs"
            value={address}
            onChange={(event) => setAddress(event.currentTarget.value)}
            placeholder={copy.addressPlaceholder}
            autoComplete="off"
            spellCheck={false}
            data-remote-address
          />
        </Label>
        <Label className="flex w-48 max-w-full flex-col items-start gap-1 text-xs">
          {copy.codeLabel}
          <Input
            className="font-mono text-xs uppercase sm:text-xs"
            value={code}
            onChange={(event) => setCode(event.currentTarget.value)}
            placeholder="XXXX-XXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            data-remote-code-input
          />
        </Label>
        <BusyButton
          type="submit"
          size="sm"
          loading={action.busy === 'connect'}
          disabled={!address.trim() || !code.trim()}
          data-remote-connect
        >
          <Link2 aria-hidden="true" />
          {copy.connect}
        </BusyButton>
      </form>
    </SettingsRow>
  )
}

export function PeerSettings({
  view,
  renderGrants,
}: {
  view: RemoteView
  renderGrants: (peer: RemotePeerView, grantor: RemoteGrantorView) => ReactNode
}) {
  const copy = useCopy(remoteSettingsCopy)
  const grantor = view.grantor
  const peers = grantor?.peers ?? []
  const confirmed = peers.filter((peer) => peer.confirmed)
  const label = (peer: RemotePeerView) =>
    confirmed.some((other) => other.name === peer.name && other.id !== peer.id)
      ? `${peer.name} (${peer.fingerprint})`
      : peer.name
  return (
    <>
      <SettingsSection title={copy.thisComputer}>
        <SettingsRow
          title={<span className="break-all">{view.identity.name}</span>}
          description={grantor ? copy.nameHint : copy.hostOnly}
          control={
            <>
              <span className="text-muted-foreground text-xs">{copy.fingerprint}</span>
              <Fingerprint value={view.identity.fingerprint} />
            </>
          }
        />
      </SettingsSection>
      {grantor ? (
        <>
          <SettingsSection title={copy.addComputer}>
            <InviteRow />
            <ConnectRow />
          </SettingsSection>
          <SettingsSection title={copy.grantees} data-remote-grantees>
            {view.pendingRemovals?.map((fingerprint) => (
              <SettingsRow
                key={fingerprint}
                title={
                  <span className="text-warning-foreground text-xs" data-remote-notification>
                    {copy.notNotified(fingerprint)}
                  </span>
                }
              />
            ))}
            {peers.map((peer) => (
              <PeerRow key={peer.id} peer={peer} onForget={() => forgetGrantee(peer.id)}>
                {peer.confirmed ? renderGrants(peer, grantor) : null}
              </PeerRow>
            ))}
            {!peers.length ? (
              <SettingsRow title={<span className="font-normal text-muted-foreground">{copy.granteesEmpty}</span>} />
            ) : null}
            {confirmed.length > 1 ? (
              <SettingsRow
                title={
                  <span className="font-normal text-muted-foreground text-xs">
                    {copy.directOnly(label(confirmed[0]), label(confirmed[1]))}
                  </span>
                }
              />
            ) : null}
          </SettingsSection>
        </>
      ) : null}
    </>
  )
}
