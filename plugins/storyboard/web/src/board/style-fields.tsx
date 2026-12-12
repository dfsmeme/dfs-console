import { type BoardStyle, STYLE_FREEDOMS, STYLES_LIMIT, type StyleBrief, type StyleLayer } from '@dfs/contracts'
import { AutoField } from '@dfs/ui/components/auto-field'
import { FailureText } from '@dfs/ui/components/failure-detail'
import { Field } from '@dfs/ui/components/side'
import { Button } from '@dfs/ui/components/ui/button'
import { SegmentedControl, SegmentedControlItem } from '@dfs/ui/components/ui/segmented-control'
import { onHostShown } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { BookmarkPlus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { fetchStyles } from '@/lib/api'
import type { StoryboardState, StylesResponse, WriteResponse } from '../../../shared/api'
import { styleFieldsCopy } from '../copy/board/style-fields'
import { MainStyleCard, MainStylePicker } from './main-style'
import { AddStyle, LayerList, StyleList } from './style-list'
import { styleDraftOf } from './style-text'

export function useStyles() {
  const [styles, setStyles] = useState<StylesResponse | null>(null)
  const load = useCallback(() => {
    fetchStyles()
      .then(setStyles)
      .catch((error: Error) => setStyles({ ok: false, error: error.message, styles: [] }))
  }, [])
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    const stop = onHostShown(load)
    return () => {
      window.removeEventListener('focus', load)
      stop()
    }
  }, [load])
  return { styles, reload: load }
}

export type Styles = ReturnType<typeof useStyles>

function LibraryFailure({ styles }: { styles: StylesResponse | null }) {
  const copy = useCopy(styleFieldsCopy)

  return styles && !styles.ok ? (
    <FailureText message={styles.error ?? ''} fallback={copy.cantConnect} className="text-muted-foreground text-xs" />
  ) : null
}

function AttachedStyles({
  label,
  ids,
  state,
  styles,
  disabled,
  only,
  onIds,
}: {
  label: string
  ids: readonly string[]
  state: StoryboardState
  styles: Styles
  disabled: boolean
  only: (style: StyleBrief) => boolean
  onIds: (ids: string[], label: string) => void
}) {
  const copy = useCopy(styleFieldsCopy)

  return (
    <Field
      label={label}
      extra={
        <AddStyle
          ids={ids}
          styles={styles.styles}
          full={ids.length >= STYLES_LIMIT}
          disabled={disabled}
          only={only}
          onAdd={(id) => onIds([...ids, id], copy.add(label))}
        />
      }
    >
      <StyleList ids={ids} styleOf={(id) => state.styles[id]} disabled={disabled} onIds={onIds} />
      {ids.length === 0 ? <p className="text-muted-foreground text-sm">{copy.none}</p> : null}
    </Field>
  )
}

function NotesField({
  notes,
  version,
  disabled,
  onSave,
}: {
  notes: string
  version: number
  disabled: boolean
  onSave: (notes: string, version: number) => Promise<WriteResponse | null>
}) {
  const copy = useCopy(styleFieldsCopy)

  return (
    <Field label={copy.notes}>
      <AutoField
        value={notes}
        version={version}
        disabled={disabled}
        label={copy.notes}
        onSave={(text, base) => onSave(text.trim(), base)}
        testId="style-notes"
      />
    </Field>
  )
}

function Layers({
  layers,
  state,
  styles,
  disabled,
  onSaveAs,
}: {
  layers: readonly StyleLayer[]
  state: StoryboardState
  styles: Styles
  disabled: boolean
  onSaveAs: (look: string) => void
}) {
  const copy = useCopy(styleFieldsCopy)

  if (!layers.length) return null
  const draft = styleDraftOf(layers, state.styles)
  return (
    <Field
      label={copy.layers}
      extra={
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled || !draft || !styles.styles?.ok}
          onClick={() => onSaveAs(draft)}
          data-testid="style-save-as"
        >
          <BookmarkPlus />
          {copy.saveAs}
        </Button>
      }
    >
      <LayerList layers={layers} styleOf={(id) => state.styles[id]} />
    </Field>
  )
}

function InheritedLine({
  name,
  disabled,
  onConfirm,
}: {
  name: string | null
  disabled: boolean
  onConfirm: () => void
}) {
  const copy = useCopy(styleFieldsCopy)

  return (
    <div className="flex items-center gap-2" data-testid="main-style-inherited">
      <p className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
        {name ? copy.inheritedFrom(name) : copy.inheritedPrev}
      </p>
      <Button variant="ghost" size="xs" disabled={disabled} onClick={onConfirm} data-testid="main-style-confirm">
        {copy.confirm}
      </Button>
    </div>
  )
}

export function BoardStyleFields({
  state,
  styles,
  disabled,
  onStyle,
  onConfirmInherited,
  onSaveAs,
}: {
  state: StoryboardState
  styles: Styles
  disabled: boolean
  onStyle: (style: BoardStyle, version: number, label: string) => Promise<WriteResponse | null>
  onConfirmInherited: () => void
  onSaveAs: (look: string) => void
}) {
  const copy = useCopy(styleFieldsCopy)

  const [picking, setPicking] = useState(false)
  const { style } = state
  const save = (patch: Partial<BoardStyle>, label: string, version = state.version) =>
    onStyle({ ...style, ...patch }, version, label)
  return (
    <>
      <Field
        label={copy.main}
        extra={
          <Button
            variant="ghost"
            size="xs"
            disabled={disabled || !styles.styles?.ok}
            onClick={() => setPicking(true)}
            data-testid="main-style-pick"
          >
            {style.main ? copy.change : copy.pick}
          </Button>
        }
      >
        {style.main ? (
          <MainStyleCard
            id={style.main}
            style={state.styles[style.main]}
            disabled={disabled}
            onRemove={() => void save({ main: null }, copy.removeMain)}
          />
        ) : (
          <p className="text-muted-foreground text-sm" data-testid="main-style-empty">
            {style.noMain ? copy.noMain : copy.unpicked}
          </p>
        )}
        {state.inheritedStyle && (style.main || style.noMain) ? (
          <InheritedLine name={state.inheritedStyle.name} disabled={disabled} onConfirm={onConfirmInherited} />
        ) : null}
        <LibraryFailure styles={styles.styles} />
      </Field>
      {style.main ? (
        <Field label={copy.freedom}>
          <SegmentedControl size="sm" aria-label={copy.freedom} className="w-full" data-testid="style-freedom">
            {STYLE_FREEDOMS.map((freedom) => (
              <SegmentedControlItem
                key={freedom}
                className="flex-1"
                aria-current={(style.freedom ?? 'balanced') === freedom ? 'page' : undefined}
                disabled={disabled}
                onClick={() => {
                  if ((style.freedom ?? 'balanced') !== freedom) void save({ freedom }, copy.setFreedom)
                }}
                data-freedom={freedom}
              >
                {copy[freedom]}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </Field>
      ) : null}
      <MainStylePicker
        open={picking}
        main={style.main}
        noMain={style.noMain}
        styles={styles.styles}
        disabled={disabled}
        onClose={() => setPicking(false)}
        onPick={(id) =>
          void save(
            { main: id, noMain: false, styleIds: style.styleIds.filter((other) => other !== id) },
            copy.changeMain,
          )
        }
        onNone={() => void save({ main: null, noMain: true }, copy.noMain)}
      />
      <AttachedStyles
        label={copy.brand}
        ids={style.styleIds}
        state={state}
        styles={styles}
        disabled={disabled}
        only={(brief) => brief.brand && brief.id !== style.main}
        onIds={(styleIds, label) => void save({ styleIds }, label)}
      />
      <NotesField
        notes={style.notes}
        version={state.version}
        disabled={disabled}
        onSave={(notes, version) => save({ notes }, copy.editNotes, version)}
      />
      <Layers layers={state.layers} state={state} styles={styles} disabled={disabled} onSaveAs={onSaveAs} />
    </>
  )
}
