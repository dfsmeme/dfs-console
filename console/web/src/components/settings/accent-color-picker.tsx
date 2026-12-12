import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Popover, PopoverClose, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { Separator } from '@dfs/ui/components/ui/separator'
import { PlusIcon, XIcon } from 'lucide-react'
import { type PointerEvent, useRef, useState } from 'react'
import { hexToHsv, hsvToHex, normalizeAccentColor } from '@/lib/color'
import { accentColorPickerCopy } from '../../copy/components/settings/accent-color-picker'
import { useCopy } from '../../lib/language'
import { ColorHueSlider, ColorSaturationValuePlane } from './color-picker'

const FALLBACK_ACCENT_COLOR = '#2563eb'

function CustomColorPanel({
  value,
  onPreview,
  onCommit,
  showAddButton,
}: {
  value: string
  onPreview: (value: string) => void
  onCommit: (value: string) => void
  showAddButton: boolean
}) {
  const copy = useCopy(accentColorPickerCopy)

  const [hsv, setHsv] = useState(() => hexToHsv(value))
  const current = hsvToHex(hsv.h, hsv.s, hsv.v)
  const [hexDraft, setHexDraft] = useState<string | null>(null)
  const [synced, setSynced] = useState(value)
  if (synced !== value) {
    setSynced(value)
    if (current !== value.toLowerCase()) {
      setHsv(hexToHsv(value))
      setHexDraft(null)
    }
  }
  const drag = useRef<string | null>(null)
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button === 0) drag.current = current
  }
  const change = (next: typeof hsv) => {
    setHsv(next)
    const color = hsvToHex(next.h, next.s, next.v)
    if (drag.current === null) {
      onCommit(color)
      return
    }
    drag.current = color
    onPreview(color)
  }
  const endDrag = () => {
    const color = drag.current
    drag.current = null
    if (color !== null) onCommit(color)
  }

  return (
    <div className="w-52">
      <div onPointerDownCapture={startDrag}>
        <ColorSaturationValuePlane
          label={copy.accent}
          value={hsv}
          onChange={change}
          onInteractionEnd={endDrag}
          className="rounded-lg"
        />
      </div>
      <div className="grid gap-3 pt-3">
        <div onPointerDownCapture={startDrag}>
          <ColorHueSlider
            label={copy.hue}
            value={hsv.h}
            onChange={(h) => change({ ...hsv, h })}
            onInteractionEnd={endDrag}
          />
        </div>
        <Input
          value={hexDraft ?? current}
          onChange={(event) => {
            const next = event.currentTarget.value
            setHexDraft(next)
            if (!/^#[\da-f]{6}$/i.test(next)) return
            setHsv(hexToHsv(next))
            onCommit(next)
          }}
          onBlur={() => setHexDraft(null)}
          aria-label={copy.hex}
          spellCheck={false}
          size="sm"
          className="font-mono text-xs sm:text-xs"
        />
        {showAddButton ? (
          <PopoverClose
            render={
              <Button type="button" size="sm" onClick={() => onCommit(current)}>
                {copy.useColor}
              </Button>
            }
          />
        ) : null}
      </div>
    </div>
  )
}

export function AccentColorPicker({
  name,
  value,
  disabled,
  onCommit,
}: {
  name: string
  value: string | null
  disabled?: boolean
  onCommit: (value: string) => void
}) {
  const copy = useCopy(accentColorPickerCopy)

  const stored = value ?? ''
  const [draft, setDraft] = useState<{ color: string; base: string; previewing: boolean } | null>(null)
  const popup = useRef<HTMLDivElement>(null)
  if (draft !== null && draft.base !== stored) setDraft(null)
  const shown = draft !== null && draft.base === stored ? draft.color : stored
  const normalized = normalizeAccentColor(shown)
  const commit = (color: string) => {
    const next = normalizeAccentColor(color) ?? ''
    setDraft({ color: next, base: stored, previewing: false })
    onCommit(next)
  }

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open && draft?.previewing && draft.base === stored) commit(draft.color)
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="outline"
            className="text-muted-foreground"
            aria-label={normalized ? copy.accentOf(name, normalized) : copy.chooseFor(name)}
          />
        }
      >
        {normalized ? (
          <>
            <span
              aria-hidden="true"
              className="size-3.5 shrink-0 rounded-sm border border-foreground/15"
              style={{ backgroundColor: normalized }}
            />
            <span className="font-mono text-foreground text-xs">{normalized}</span>
          </>
        ) : (
          <>
            <PlusIcon aria-hidden="true" />
            {copy.choose}
          </>
        )}
      </PopoverTrigger>
      <PopoverPopup ref={popup} initialFocus={popup} side="bottom" align="end" sideOffset={6}>
        <CustomColorPanel
          value={normalized ?? FALLBACK_ACCENT_COLOR}
          onPreview={(color) => setDraft({ color: normalizeAccentColor(color) ?? '', base: stored, previewing: true })}
          onCommit={commit}
          showAddButton={!normalized}
        />
        {normalized ? (
          <>
            <Separator className="my-3" />
            <PopoverClose
              render={
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="w-full justify-start text-muted-foreground"
                  onClick={() => commit('')}
                />
              }
            >
              <XIcon aria-hidden="true" />
              {copy.clear}
            </PopoverClose>
          </>
        ) : null}
      </PopoverPopup>
    </Popover>
  )
}
