import { localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { ChevronsUpDown, Plus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { climbAction, updateClimb, useClimbScope } from '@/lib/climbs'
import { useProviders } from '@/lib/providers'
import { navigate } from '@/lib/router'
import { settingsPath } from '@/lib/settings-sections'
import { PROVIDER_IDS, PROVIDERS_SECTION, type ProviderId, type ProviderStatus } from '../../../../shared/api'
import {
  CLIMB_SOURCE_NAMES,
  type ClimbAgent,
  type ClimbCriterion,
  type ClimbView,
  type UpdateClimbBody,
} from '../../../../shared/climbs'
import { climbSetupCopy } from '../../copy/components/chat/climb-setup'
import { manageAgentsCopy } from '../../copy/components/settings/manage-agents'
import { useCopy } from '../../lib/language'

const AGENT_SEPARATOR = '\u0000'
const ROUNDS_MAX = 10

function agentValue(agent: Pick<ClimbAgent, 'provider' | 'model'>) {
  return `${agent.provider}${AGENT_SEPARATOR}${agent.model}`
}

function agentOf(value: string): ClimbAgent | null {
  const [provider, model] = value.split(AGENT_SEPARATOR)
  if (!provider || !model || !(PROVIDER_IDS as readonly string[]).includes(provider)) return null
  return { provider: provider as ProviderId, model, effort: null }
}

function agentOptions(providers: readonly ProviderStatus[] | undefined) {
  const options = (providers ?? [])
    .filter((provider) => provider.enabled && provider.installed)
    .flatMap((provider) =>
      provider.models.map((model) => ({
        value: agentValue({ provider: provider.id, model: model.id }),
        label: `${provider.name} · ${model.name}`,
      })),
    )
  return options
}

function Row({ label, children, htmlFor }: { label: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[5rem_minmax(0,1fr)] sm:items-start sm:gap-3">
      <Label htmlFor={htmlFor} className="pt-1.5 text-muted-foreground text-xs sm:text-sm">
        {label}
      </Label>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

function ScopePicker({
  climb,
  disabled,
  onScope,
}: {
  climb: ClimbView
  disabled: boolean
  onScope: (scope: string[]) => void
}) {
  const copy = useCopy(climbSetupCopy)

  const [open, setOpen] = useState(false)
  const { scope, error } = useClimbScope(climb.id, open)
  const picked = new Set(climb.settings.scope)
  const groups = useMemo(() => {
    const byGroup = new Map<string, NonNullable<typeof scope>['items']>()
    for (const item of scope?.items ?? []) {
      const key = item.group ?? ''
      byGroup.set(key, [...(byGroup.get(key) ?? []), item])
    }
    return [...byGroup.entries()]
  }, [scope])
  const names = climb.settings.scope.map((id) => climb.scopeLabels[id] ?? id)
  const toggle = (id: string) => {
    const next = picked.has(id) ? climb.settings.scope.filter((each) => each !== id) : [...climb.settings.scope, id]
    onScope(next)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        render={<Button variant="outline" className="w-full justify-between font-normal" data-climb-scope />}
      >
        <span className="truncate">
          {names.length ? names.join(copy.listSep) : copy.whole(localized(climb.target.name))}
        </span>
        <ChevronsUpDown aria-hidden="true" className="opacity-60" />
      </PopoverTrigger>
      <PopoverPopup align="start" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="flex max-h-80 flex-col gap-2 overflow-y-auto p-2">
          <Label className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm">
            <Checkbox checked={!climb.settings.scope.length} onCheckedChange={() => onScope([])} />
            {copy.whole(localized(climb.target.name))}
          </Label>
          {error ? (
            <p className="px-1.5 text-destructive-foreground text-xs">
              {copy.loadFailed}
              {error}
            </p>
          ) : null}
          {scope === null && !error ? (
            <p className="flex items-center gap-2 px-1.5 text-muted-foreground text-xs">
              <Spinner className="size-3" aria-hidden="true" />
              {copy.loading}
            </p>
          ) : null}
          {scope?.problem ? <p className="px-1.5 text-muted-foreground text-xs">{scope.problem}</p> : null}
          {groups.map(([group, items]) => (
            <div key={group} className="flex flex-col gap-0.5">
              {group ? <p className="px-1.5 pt-1 text-muted-foreground text-xs">{group}</p> : null}
              {items.map((item) => (
                <Label key={item.id} className="flex items-start gap-2 rounded-md px-1.5 py-1 text-sm">
                  <Checkbox className="mt-0.5" checked={picked.has(item.id)} onCheckedChange={() => toggle(item.id)} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{item.label}</span>
                    {item.detail ? (
                      <span className="line-clamp-1 text-muted-foreground text-xs">{item.detail}</span>
                    ) : null}
                  </span>
                </Label>
              ))}
            </div>
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  )
}

function CriterionRow({
  criterion,
  dimensionName,
  disabled,
  onText,
  onRemove,
}: {
  criterion: ClimbCriterion
  dimensionName: string | null
  disabled: boolean
  onText: (text: string) => void
  onRemove: () => void
}) {
  const copy = useCopy(climbSetupCopy)

  const [text, setText] = useState(criterion.text)
  return (
    <li className="flex items-start gap-1.5" data-climb-criterion={criterion.source}>
      <span className="flex shrink-0 flex-col items-start gap-0.5 pt-1.5">
        <Badge variant="outline" size="sm">
          {localized(CLIMB_SOURCE_NAMES[criterion.source])}
        </Badge>
        {dimensionName ? <span className="text-[0.6875rem] text-muted-foreground">{dimensionName}</span> : null}
      </span>
      <Textarea
        aria-label={copy.criteria}
        className="min-h-0 flex-1"
        rows={1}
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          if (text.trim() !== criterion.text) onText(text.trim())
        }}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copy.removeThis}
        title={copy.removeThis}
        disabled={disabled}
        onClick={onRemove}
        className="mt-0.5 shrink-0 text-muted-foreground"
      >
        <X />
      </Button>
    </li>
  )
}

export function ClimbSetup({ climb, onClimb }: { climb: ClimbView; onClimb: (climb: ClimbView) => void }) {
  const copy = useCopy(climbSetupCopy)

  const providers = useProviders().response?.providers
  const [pending, setPending] = useState<string | null>(null)
  const [request, setRequest] = useState(climb.settings.request)
  const [rounds, setRounds] = useState(String(climb.settings.maxRounds))
  const [adding, setAdding] = useState('')
  const busy = pending !== null
  const dimensionName = (id: string | null) =>
    id ? (climb.target.dimensions.find((dimension) => dimension.id === id)?.name ?? id) : null
  const agents = useCopy(manageAgentsCopy)
  const options = agentOptions(providers)
  const disabled = (agent: ClimbAgent) => providers?.some((p) => p.id === agent.provider && !p.enabled)
  const unavailable = [climb.settings.improver, climb.settings.reviewer].some(disabled)

  const run = async (label: string, work: () => Promise<ClimbView>) => {
    setPending(label)
    try {
      onClimb(await work())
      return true
    } catch (error) {
      toastManager.add({ title: copy.failed(label), description: (error as Error).message, type: 'error' })
      return false
    } finally {
      setPending(null)
    }
  }
  const save = (body: UpdateClimbBody) => run(copy.save, () => updateClimb(climb.id, body))
  const criteria = climb.settings.criteria
  const setCriteria = (next: ClimbCriterion[]) => save({ criteria: next })
  const pendingText = (): UpdateClimbBody => {
    const body: UpdateClimbBody = {}
    if (request.trim() !== climb.settings.request) body.request = request.trim()
    const count = Number(rounds)
    if (Number.isInteger(count) && count !== climb.settings.maxRounds) body.maxRounds = count
    return body
  }
  const start = async () => {
    const body = pendingText()
    if (Object.keys(body).length && !(await save(body))) return
    await run(copy.start, () => climbAction(climb.id, 'start'))
  }

  return (
    <div className="flex flex-col gap-3 border-t px-3 py-3" data-climb-setup>
      <Row label={copy.dimensions}>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
          {climb.target.dimensions.map((dimension) => (
            <Label key={dimension.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={climb.settings.dimensions.includes(dimension.id)}
                disabled={busy}
                onCheckedChange={(checked) =>
                  void save({
                    dimensions: checked
                      ? [...climb.settings.dimensions, dimension.id]
                      : climb.settings.dimensions.filter((id) => id !== dimension.id),
                  })
                }
              />
              {localized(dimension.name)}
            </Label>
          ))}
        </div>
      </Row>
      <Row label={copy.scope}>
        <ScopePicker climb={climb} disabled={busy} onScope={(scope) => void save({ scope })} />
      </Row>
      <Row label={copy.maxRounds} htmlFor={`${climb.id}-rounds`}>
        <Input
          id={`${climb.id}-rounds`}
          type="number"
          min={1}
          max={ROUNDS_MAX}
          className="w-24"
          value={rounds}
          disabled={busy}
          onChange={(event) => setRounds(event.target.value)}
          onBlur={() => {
            const count = Number(rounds)
            if (Number.isInteger(count) && count >= 1 && count <= ROUNDS_MAX && count !== climb.settings.maxRounds)
              void save({ maxRounds: count })
            else setRounds(String(climb.settings.maxRounds))
          }}
        />
      </Row>
      <Row label={copy.request} htmlFor={`${climb.id}-request`}>
        <Textarea
          id={`${climb.id}-request`}
          rows={2}
          value={request}
          disabled={busy}
          onChange={(event) => setRequest(event.target.value)}
          onBlur={() => {
            if (request.trim() !== climb.settings.request) void save({ request: request.trim() })
          }}
        />
      </Row>
      <Row label={copy.criteria}>
        <ul className="flex flex-col gap-1.5" data-climb-criteria>
          {criteria.map((criterion, index) => (
            <CriterionRow
              key={criterion.text}
              criterion={criterion}
              dimensionName={localized(dimensionName(criterion.dimension))}
              disabled={busy}
              onText={(text) =>
                void setCriteria(
                  text
                    ? criteria.map((each, at) => (at === index ? { ...each, text } : each))
                    : criteria.filter((_, at) => at !== index),
                )
              }
              onRemove={() => void setCriteria(criteria.filter((_, at) => at !== index))}
            />
          ))}
          <li className="flex items-center gap-1.5">
            <Input
              aria-label={copy.newCriterion}
              placeholder={copy.newOne}
              value={adding}
              disabled={busy}
              onChange={(event) => setAdding(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || !adding.trim()) return
                event.preventDefault()
                void setCriteria([...criteria, { text: adding.trim(), dimension: null, source: 'owner' }]).then(
                  (ok) => ok && setAdding(''),
                )
              }}
            />
            <Button
              variant="outline"
              size="icon"
              aria-label={copy.add}
              title={copy.add}
              disabled={busy || !adding.trim()}
              onClick={() =>
                void setCriteria([...criteria, { text: adding.trim(), dimension: null, source: 'owner' }]).then(
                  (ok) => ok && setAdding(''),
                )
              }
            >
              <Plus />
            </Button>
          </li>
        </ul>
      </Row>
      {(['improver', 'reviewer'] as const).map((role) => (
        <Row key={role} label={role === 'improver' ? copy.improver : copy.reviewer}>
          <Select
            value={agentValue(climb.settings[role])}
            disabled={busy}
            onValueChange={(value) => {
              const agent = typeof value === 'string' ? agentOf(value) : null
              if (agent && value !== agentValue(climb.settings[role])) void save({ [role]: agent })
            }}
          >
            <SelectTrigger
              className="w-full min-w-0"
              aria-label={role === 'improver' ? copy.improverAgent : copy.reviewerAgent}
            >
              <SelectValue>
                {options.find((option) => option.value === agentValue(climb.settings[role]))?.label ??
                  [
                    climb.settings[role].provider,
                    climb.settings[role].model,
                    disabled(climb.settings[role]) ? agents.disabled : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="start" alignItemWithTrigger={false}>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Row>
      ))}
      <div className="flex justify-end gap-2">
        {unavailable ? (
          <Button variant="outline" onClick={() => navigate(settingsPath(PROVIDERS_SECTION))}>
            {agents.manage}
          </Button>
        ) : null}
        <Button
          onClick={() => void start()}
          disabled={busy || unavailable || !climb.settings.dimensions.length || !climb.target.available}
          data-climb-start
        >
          {pending === copy.start ? <Spinner aria-hidden="true" /> : null}
          {pending === copy.start ? copy.starting : copy.start}
        </Button>
      </div>
    </div>
  )
}
