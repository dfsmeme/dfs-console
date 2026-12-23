import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@dfs/ui/components/ui/input-group'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Switch } from '@dfs/ui/components/ui/switch'
import { cn } from '@dfs/ui/lib/utils'
import { FolderOpen } from 'lucide-react'
import { type ChangeEvent, type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { openDirectoryPicker } from '@/lib/directory-picker'
import { useCachedProjectList } from '@/lib/projects'
import { resetSetting, saveSetting, shownSettingValue } from '@/lib/settings'
import { useUnsaved } from '@/lib/unsaved-guard'
import type { SettingInfo, SettingJson, SettingNote, SettingValue } from '../../../../shared/api'
import { directoryPickerCopy } from '../../copy/components/directory-picker/directory-picker'
import { settingFieldCopy } from '../../copy/components/settings/setting-field'
import { useCopy } from '../../lib/language'
import { SettingResetButton, SettingsRow } from './settings-layout'

type Save = (value: SettingValue) => Promise<SettingInfo | null>

interface ControlProps {
  setting: SettingInfo
  disabled: boolean
  invalid: boolean
  onSave: Save
  onDiscard: () => void
}

function DraftInput({
  setting,
  disabled,
  invalid,
  onSave,
  onDiscard,
  parse,
  type,
  className,
  suffix,
}: ControlProps & {
  parse: (draft: string) => SettingValue
  type: 'text' | 'password' | 'number'
  className: string
  suffix?: string
}) {
  const copy = useCopy(settingFieldCopy)

  const home = useCachedProjectList()?.home ?? null
  const shown = (raw: SettingJson) => shownSettingValue(setting, raw, home)
  const value = shown(setting.value)
  const [draft, setDraft] = useState(value)
  const editing = useRef(false)
  const committing = useRef(false)

  useLayoutEffect(() => {
    if (!editing.current) setDraft(value)
  }, [value])
  useUnsaved(draft.trim() !== value)

  const commit = async () => {
    if (committing.current) return
    if (draft.trim() === value) {
      editing.current = false
      setDraft(value)
      onDiscard()
      return
    }
    committing.current = true
    const saved = await onSave(parse(draft))
    committing.current = false
    if (!saved) return
    editing.current = false
    setDraft(shown(saved.value))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      void commit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      editing.current = false
      setDraft(value)
      onDiscard()
    }
  }

  const inputProps = {
    type,
    value: draft,
    disabled,
    'aria-label': suffix ? copy.withUnit(localized(setting.label), suffix) : localized(setting.label),
    'aria-invalid': invalid || undefined,
    placeholder: setting.secret
      ? setting.value
        ? copy.secretSaved
        : copy.secretEmpty
      : setting.input.type === 'string'
        ? (localized(setting.input.placeholder) ?? undefined)
        : undefined,
    min: setting.input.type === 'number' ? setting.input.min : undefined,
    max: setting.input.type === 'number' ? setting.input.max : undefined,
    step: setting.input.type === 'number' ? (setting.input.step ?? 'any') : undefined,
    spellCheck: false,
    autoComplete: type === 'password' ? 'new-password' : 'off',
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      editing.current = true
      setDraft(event.currentTarget.value)
    },
    onBlur: () => void commit(),
    onKeyDown,
  }
  if (type !== 'number') {
    return <Input {...inputProps} className={cn('w-full min-w-0 font-mono text-xs sm:text-xs', className)} />
  }
  return (
    <InputGroup className={cn('w-full min-w-0', className)}>
      <InputGroupInput
        {...inputProps}
        className="tabular-nums [&_input]:[appearance:textfield] [&_input::-webkit-inner-spin-button]:appearance-none [&_input::-webkit-outer-spin-button]:appearance-none"
      />
      {suffix ? (
        <InputGroupAddon align="inline-end" aria-hidden="true">
          <InputGroupText className="text-xs">{suffix}</InputGroupText>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  )
}

function SettingControl(props: ControlProps) {
  const copy = useCopy(settingFieldCopy)

  const { setting, disabled, onSave } = props
  const { input } = setting
  switch (input.type) {
    case 'boolean':
      return (
        <Switch
          checked={setting.value === true}
          disabled={disabled}
          aria-label={localized(setting.label)}
          className={cn(disabled && 'data-disabled:data-unchecked:bg-foreground/20 data-disabled:opacity-80')}
          onCheckedChange={(checked) => void onSave(checked)}
        />
      )
    case 'enum': {
      const current = input.options.find((option) => option.value === setting.value)
      return (
        <div className="w-36 @min-[32rem]/settings-row:w-40">
          <Select
            value={String(setting.value)}
            disabled={disabled}
            onValueChange={(value) => {
              if (typeof value === 'string' && value !== setting.value) void onSave(value)
            }}
          >
            <SelectTrigger className="w-full min-w-0" aria-label={localized(setting.label)}>
              <SelectValue>{localized(current?.label) ?? String(setting.value)}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {input.options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.value === setting.defaultValue
                    ? copy.defaultOption(localized(option.label))
                    : localized(option.label)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      )
    }
    case 'number':
      return (
        <DraftInput
          {...props}
          type="number"
          parse={(draft) => (draft.trim() === '' ? Number.NaN : Number(draft))}
          className="w-32 @min-[32rem]/settings-row:w-40"
          suffix={localized(input.unit) ?? undefined}
        />
      )
    case 'string':
      if (setting.pick) return <PickedDirInput {...props} />
      return (
        <DraftInput
          {...props}
          type={setting.secret ? 'password' : 'text'}
          parse={(draft) => (setting.secret ? draft.trim() : draft)}
          className="@min-[32rem]/settings-row:w-80"
        />
      )
  }
}

function PickedDirInput(props: ControlProps) {
  const copy = useCopy(settingFieldCopy)
  const pickerCopy = useCopy(directoryPickerCopy)
  const { setting, disabled, onSave } = props
  const home = useCachedProjectList()?.home ?? null
  const value = typeof setting.value === 'string' ? setting.value : ''
  const fallback = typeof setting.defaultValue === 'string' ? setting.defaultValue : ''
  const pick = async () => {
    const path = await openDirectoryPicker({
      title: localized(setting.label),
      purpose: setting.pick ?? 'read',
      confirmLabel: pickerCopy.choose,
      start: value || fallback || home,
      current: value || null,
      defaultPath: fallback || null,
    })
    if (path) await onSave(path)
  }
  return (
    <div className="flex w-full min-w-0 gap-2 @min-[32rem]/settings-row:w-96">
      <DraftInput {...props} type="text" parse={(draft) => draft} className="min-w-0 flex-1" />
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => void pick()}
        aria-label={copy.chooseFor(localized(setting.label))}
        data-setting-pick={setting.key}
      >
        <FolderOpen aria-hidden="true" />
        <span className="max-sm:sr-only">{copy.choose}</span>
      </Button>
    </div>
  )
}

export function SettingNoteLine({ note }: { note: SettingNote }) {
  const copy = useCopy(settingFieldCopy)

  return (
    <p className={cn('break-words', note.tone === 'warning' ? 'text-warning-foreground' : 'text-muted-foreground')}>
      <ErrorText text={note.text} />
      {note.link ? (
        <>
          {copy.colon}
          <a
            href={note.link}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-foreground underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground"
          >
            {note.link}
          </a>
        </>
      ) : null}
    </p>
  )
}

export function SettingFieldRow({ setting, status }: { setting: SettingInfo; status?: ReactNode }) {
  const copy = useCopy(settingFieldCopy)

  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const locked = setting.source === 'env'

  const run = async (action: () => Promise<SettingInfo>) => {
    setBusy(true)
    setError(null)
    try {
      return await action()
    } catch (caught) {
      setError((caught as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }

  const changed = setting.source === 'stored' && setting.value !== setting.defaultValue
  return (
    <SettingsRow
      data-setting={setting.key}
      inline={setting.input.type !== 'string'}
      title={localized(setting.label)}
      description={localized(setting.description)}
      resetAction={
        !locked && changed ? (
          <SettingResetButton
            label={localized(setting.label)}
            disabled={busy}
            onClick={() => void run(() => resetSetting(setting.key))}
          />
        ) : null
      }
      status={
        locked || setting.note || error || status ? (
          <>
            {locked ? (
              <p>
                {copy.envPrefix}{' '}
                <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-foreground">{setting.env}</code>{' '}
                {copy.envSuffix}
              </p>
            ) : null}
            {setting.note ? <SettingNoteLine note={setting.note} /> : null}
            {status}
            {error ? (
              <p role="alert" className="text-destructive-foreground">
                <ErrorText text={error} />
              </p>
            ) : null}
          </>
        ) : null
      }
      control={
        <SettingControl
          setting={setting}
          disabled={locked || (busy && (setting.input.type === 'boolean' || setting.input.type === 'enum'))}
          invalid={error !== null}
          onSave={(value) => run(() => saveSetting(setting.key, value))}
          onDiscard={() => setError(null)}
        />
      }
    />
  )
}
