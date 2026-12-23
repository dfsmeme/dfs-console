import { copyOf, FRAME_SIZE_MAX, FRAME_SIZE_MIN } from '@dfs/contracts'
import { type Choice, ChoiceSelect } from '@dfs/ui/components/choice-select'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@dfs/ui/components/item-menu'
import { materialRefOf, pickedText, RefPicker } from '@dfs/ui/components/ref-picker'
import { Field, Side } from '@dfs/ui/components/side'
import { Button } from '@dfs/ui/components/ui/button'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { Input } from '@dfs/ui/components/ui/input'
import { useCopy } from '@dfs/ui/lib/language'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { Eye, Link2 } from 'lucide-react'
import { useState } from 'react'
import type { PanelView, StoryboardState } from '../../../shared/api'
import { boardSideCopy } from '../copy/board/board-side'
import { FillIcon, fillLabel } from './fill'
import { emptyPanels, type MissingItem, missingIn, missingItems, panelCode, panelTitle } from './format'
import { MISSING_MENU_ATTR } from './panel-menu-model'
import { BoardStyleFields, type Styles } from './style-fields'
import type { BoardOp, BoardWrite } from './use-board'

const SIZES = (): Choice[] => [
  { value: '1080x1920', label: copyOf(boardSideCopy).portrait },
  { value: '1920x1080', label: copyOf(boardSideCopy).landscape },
  { value: '1080x1080', label: copyOf(boardSideCopy).square },
  { value: '1080x1350', label: '4:5 1080×1350' },
]
const CUSTOM = 'custom'
const PANELS_SHOWN = 12

function inRange(value: number) {
  return Number.isInteger(value) && value >= FRAME_SIZE_MIN && value <= FRAME_SIZE_MAX
}

function CustomSize({
  width,
  height,
  disabled,
  onSize,
}: {
  width: number
  height: number
  disabled: boolean
  onSize: (width: number, height: number) => void
}) {
  const copy = useCopy(boardSideCopy)

  const [size, setSize] = useState({ width: String(width), height: String(height) })
  const next = { width: Number(size.width), height: Number(size.height) }
  const changed = next.width !== width || next.height !== height
  return (
    <form
      className="flex items-center gap-1.5 text-muted-foreground text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        onSize(next.width, next.height)
      }}
    >
      <Input
        value={size.width}
        inputMode="numeric"
        disabled={disabled}
        aria-label={copy.width}
        onChange={(event) => setSize({ ...size, width: event.target.value })}
      />
      ×
      <Input
        value={size.height}
        inputMode="numeric"
        disabled={disabled}
        aria-label={copy.height}
        onChange={(event) => setSize({ ...size, height: event.target.value })}
      />
      <Button
        type="submit"
        variant="outline"
        disabled={disabled || !changed || !inRange(next.width) || !inRange(next.height)}
      >
        {copy.apply}
      </Button>
    </form>
  )
}

export function BoardSide({
  state,
  styles,
  disabled,
  write,
  onClose,
  onSaveStyle,
}: {
  state: StoryboardState
  styles: Styles
  disabled: boolean
  write: BoardWrite
  onClose: () => void
  onSaveStyle: (look: string) => void
}) {
  const copy = useCopy(boardSideCopy)

  const [custom, setCustom] = useState(false)
  const save = (patch: Partial<BoardOp>, version: number, label: string) =>
    write([{ op: 'update_board', version, ...patch }], label, { quietConflict: true })
  const size = `${state.width}x${state.height}`
  const preset = SIZES().some((choice) => choice.value === size)
  return (
    <Side testId="board-side" title={copy.board} onClose={onClose}>
      <BoardStyleFields
        state={state}
        styles={styles}
        disabled={disabled}
        onStyle={(style, version, label) => save({ style }, version, copy.boardOf(label))}
        onConfirmInherited={() => void save({ inheritedStyle: null }, state.version, copy.confirmInherited)}
        onSaveAs={onSaveStyle}
      />
      <Field label={copy.size}>
        <ChoiceSelect
          size="default"
          value={custom || !preset ? CUSTOM : size}
          choices={[...SIZES(), { value: CUSTOM, label: copy.custom }]}
          disabled={disabled}
          label={copy.size}
          onChange={(value) => {
            setCustom(value === CUSTOM)
            if (value === CUSTOM) return
            const [width, height] = value.split('x').map(Number)
            void save({ width, height }, state.version, copy.changeSize)
          }}
          testId="frame-size"
        />
        {custom || !preset ? (
          <CustomSize
            key={size}
            width={state.width}
            height={state.height}
            disabled={disabled}
            onSize={(width, height) => void save({ width, height }, state.version, copy.changeSize)}
          />
        ) : null}
      </Field>
    </Side>
  )
}

export function MissingSide({
  scope,
  onAdd,
  state,
  panel,
  disabled,
  write,
  onAll,
  onClose,
  onPanel,
}: {
  state: StoryboardState
  panel: string | null
  scope?: readonly string[] | undefined
  onAdd: (id: string) => void
  disabled: boolean
  write: BoardWrite
  onAll: () => void
  onClose: () => void
  onPanel: (panel: string) => void
}) {
  const copy = useCopy(boardSideCopy)

  const all = missingItems(state)
  const scoped = scope ? state.panels.filter((panel) => scope.includes(panel.id)) : state.panels
  const items = scope ? missingItems({ panels: scoped }) : missingIn(all, panel)
  const empty = panel === null ? emptyPanels(scoped) : []
  const total = all.length + emptyPanels(state.panels).length
  const count = items.length + empty.length
  const title =
    panel !== null
      ? copy.missingAt(panelCode(state.panels.findIndex((item) => item.id === panel)), count)
      : scope
        ? copy.missingGroup(count)
        : copy.missing(count)
  const complete = panel !== null ? copy.panelComplete : scope ? copy.groupComplete : copy.complete
  const menu = useContextMenu(MISSING_MENU_ATTR)
  const [linking, setLinking] = useState<string | null>(null)
  return (
    <Side
      testId="missing-side"
      title={title}
      actions={
        panel === null && !scope ? null : (
          <Button variant="ghost" size="sm" onClick={onAll} data-testid="missing-all" aria-label={copy.missing(total)}>
            {copy.all(total)}
          </Button>
        )
      }
      onClose={onClose}
    >
      {count === 0 ? <p className="text-muted-foreground text-sm">{complete}</p> : null}
      <ul className="flex flex-col gap-2 empty:hidden">
        {empty.map((item) => (
          <li key={item.id} className="flex items-center gap-2 rounded-xl border p-2">
            <Button variant="ghost" size="sm" className="min-w-0 flex-1 justify-start" onClick={() => onPanel(item.id)}>
              <span className="truncate">{panelTitle(state.panels, item.id)}</span>
            </Button>
            <Button variant="outline" size="xs" disabled={disabled} onClick={() => onAdd(item.id)}>
              <Link2 />
              {copy.link}
            </Button>
          </li>
        ))}
        {items.map((item) => (
          <li
            key={item.key}
            className="flex flex-col gap-1.5 rounded-xl border p-3"
            data-testid="missing-item"
            {...{ [MISSING_MENU_ATTR]: item.key }}
          >
            <p className="text-sm wrap-anywhere">{item.what}</p>
            {item.make ? (
              <span className="flex items-center gap-1 text-muted-foreground text-xs">
                <FillIcon make={item.make} className="size-3.5" />
                {fillLabel(item.make)}
              </span>
            ) : null}
            <div className="flex items-center gap-1">
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 text-muted-foreground text-xs tabular-nums">
                {item.panels.slice(0, PANELS_SHOWN).map((panel) => (
                  <button
                    key={panel.id}
                    type="button"
                    className="cursor-pointer rounded-sm px-0.5 underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={copy.view(panelTitle(state.panels, panel.id))}
                    onClick={() => onPanel(panel.id)}
                  >
                    {panelCode(state.panels.indexOf(panel))}
                  </button>
                ))}
                {copy.panelsSuffix(item.panels.length, PANELS_SHOWN)}
              </span>
              <RefPicker
                title={copy.linkWhat(item.what)}
                disabled={disabled}
                open={linking === item.key}
                onOpenChange={(open) => setLinking(open ? item.key : null)}
                trigger={
                  <Button variant="outline" size="xs" data-testid="missing-link">
                    <Link2 />
                    {copy.link}
                  </Button>
                }
                onPick={(picked) => {
                  const { target } = item
                  void write(
                    [
                      target.kind === 'material'
                        ? { op: 'link_material', id: target.id, ref: materialRefOf(picked) }
                        : { op: 'replace_ref', from: target.ref, to: pickedText(picked) },
                    ],
                    copy.linkMaterial,
                  )
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      <MissingMenu
        menu={menu}
        items={items}
        panels={state.panels}
        lockedReason={state.readOnlyReason ? copy.readOnly(state.readOnlyReason) : null}
        onLink={(key) => {
          menu.keepFocus()
          setLinking(key)
        }}
        onPanel={onPanel}
      />
    </Side>
  )
}

function MissingMenu({
  menu,
  items,
  panels,
  lockedReason,
  onLink,
  onPanel,
}: {
  menu: ReturnType<typeof useContextMenu>
  items: readonly MissingItem[]
  panels: readonly PanelView[]
  lockedReason: string | null
  onLink: (key: string) => void
  onPanel: (panel: string) => void
}) {
  const copy = useCopy(boardSideCopy)

  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="missing">
      {(shown) => {
        const item = items.find((candidate) => candidate.key === shown.value)
        if (!item) return null
        return (
          <>
            <ItemMenuTitle title={item.what} />
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry
                icon={Link2}
                label={copy.link}
                action="link"
                disabled={lockedReason}
                onRun={() => onLink(item.key)}
              />
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              {item.panels.map((panel) => (
                <ItemMenuEntry
                  key={panel.id}
                  icon={Eye}
                  label={copy.viewPanel(panelCode(panels.indexOf(panel)))}
                  action="panel"
                  onRun={() => onPanel(panel.id)}
                />
              ))}
            </ContextMenuGroup>
          </>
        )
      }}
    </ItemMenu>
  )
}
