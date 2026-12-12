import { listSeparator } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Ellipsis, Repeat } from 'lucide-react'
import { Fragment, type ReactElement, type ReactNode, type RefObject, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Hint } from '@/components/hint'
import { headerToolsCopy } from '../copy/timeline/header-tools'
import { type ToolsLevel, toolsLevel, toolsSpace } from './header-fit'

export interface HeaderToggle {
  id: string
  icon: ReactNode
  label: string
  pressed: boolean
  button?: { icon: ReactNode; label: string }
  title: string
  onClick: () => void
}

export interface HeaderToolsProps {
  loopLabel: string | null
  onStopLoop: () => void
  toggles: readonly HeaderToggle[]
}

const SPACED = '@md:mr-2 @md:last:mr-0'

function MoreMenu({ level, loopLabel, onStopLoop, toggles }: HeaderToolsProps & { level: ToolsLevel }) {
  const copy = useCopy(headerToolsCopy)

  const everything = level === 'all'
  const loop = everything ? loopLabel : null
  const names = [...(loop ? [copy.loopOf(loop)] : []), ...toggles.map((toggle) => toggle.label)]
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copy.more(names.join(listSeparator()))}
            data-testid="timeline-more"
          />
        }
      >
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end" className="w-56">
        {loop ? (
          <MenuCheckboxItem
            checked
            onCheckedChange={onStopLoop}
            title={copy.loopOf(loop)}
            data-testid="loop-range-menu"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Repeat />
              <span className="truncate">
                {copy.loop} {loop}
              </span>
            </span>
          </MenuCheckboxItem>
        ) : null}
        {toggles.map((toggle) => (
          <MenuCheckboxItem
            key={toggle.id}
            checked={toggle.pressed}
            onCheckedChange={toggle.onClick}
            title={toggle.title}
            data-testid={`${toggle.id}-menu`}
          >
            <span className="flex min-w-0 items-center gap-2">
              {toggle.icon}
              <span className="truncate">{toggle.label}</span>
            </span>
          </MenuCheckboxItem>
        ))}
      </MenuPopup>
    </Menu>
  )
}

export function HeaderTools({ level, live, ...tools }: HeaderToolsProps & { level: ToolsLevel; live: boolean }) {
  const copy = useCopy(headerToolsCopy)

  const { loopLabel, onStopLoop, toggles } = tools
  const labeled = level === 'labels'
  const inMenu = level === 'menu' || level === 'all'
  const outside = level !== 'all'
  const hint = (label: ReactNode, child: ReactElement, key?: string) =>
    live ? (
      <Hint key={key} label={label}>
        {child}
      </Hint>
    ) : (
      <Fragment key={key}>{child}</Fragment>
    )
  const testId = (id: string) => (live ? id : undefined)
  return (
    <>
      {outside && loopLabel
        ? hint(
            copy.loopOf(loopLabel),
            <Toggle
              variant="outline"
              size="sm"
              className={cn('max-w-28', labeled && '@md:max-w-56', SPACED)}
              pressed
              onPressedChange={onStopLoop}
              data-testid={testId('loop-range')}
            >
              <Repeat />
              <span className="truncate">
                {copy.loop} {loopLabel}
              </span>
            </Toggle>,
          )
        : null}
      {inMenu ? (
        live ? (
          <MoreMenu level={level} {...tools} />
        ) : (
          <Button variant="ghost" size="icon-sm" tabIndex={-1}>
            <Ellipsis />
          </Button>
        )
      ) : (
        toggles.map((toggle) =>
          hint(
            toggle.title,
            toggle.button ? (
              <Button
                variant="outline"
                size={labeled ? 'sm' : 'icon-sm'}
                className={SPACED}
                aria-label={toggle.button.label}
                onClick={toggle.onClick}
                data-testid={testId(toggle.id)}
              >
                {toggle.button.icon}
                {labeled ? <span>{toggle.button.label}</span> : null}
              </Button>
            ) : (
              <Toggle
                variant="outline"
                size="sm"
                className={SPACED}
                pressed={toggle.pressed}
                onPressedChange={toggle.onClick}
                aria-label={toggle.label}
                data-testid={testId(toggle.id)}
              >
                {toggle.icon}
                {labeled ? <span>{toggle.label}</span> : null}
              </Toggle>
            ),
            toggle.id,
          ),
        )
      )}
    </>
  )
}

export const MEASURED_LEVELS = ['labels', 'icons', 'menu'] as const

export function useToolsLevel(
  refs: {
    header: RefObject<HTMLElement | null>
    keep: RefObject<HTMLElement | null>
    zoom: RefObject<HTMLElement | null>
    measures: RefObject<HTMLElement | null>
  },
  reserve: number,
): ToolsLevel {
  const [level, setLevel] = useState<ToolsLevel>('labels')
  const { header, keep, zoom, measures } = refs
  useLayoutEffect(() => {
    const headerElement = header.current
    const keepElement = keep.current
    const zoomElement = zoom.current
    const measureElement = measures.current
    if (!headerElement || !keepElement || !zoomElement || !measureElement) return
    const widthOf = (name: string) =>
      measureElement.querySelector(`[data-measure="${name}"]`)?.getBoundingClientRect().width ?? 0
    const decide = () => {
      const style = getComputedStyle(headerElement)
      const box = headerElement.getBoundingClientRect()
      const gap = Number.parseFloat(style.columnGap) || 0
      const shown = keepElement.getClientRects().length > 0
      const space = toolsSpace({
        innerRight: box.right - Number.parseFloat(style.paddingRight),
        gap,
        zoomWidth: zoomElement.getBoundingClientRect().width,
        keepRight: shown
          ? keepElement.getBoundingClientRect().right
          : box.left + Number.parseFloat(style.paddingLeft) - gap,
        reserve,
      })
      return toolsLevel(space, { labels: widthOf('labels'), icons: widthOf('icons'), menu: widthOf('menu') })
    }
    setLevel(decide())
    const observer = new ResizeObserver(() => {
      const next = decide()
      flushSync(() => setLevel(next))
    })
    observer.observe(headerElement)
    observer.observe(keepElement)
    observer.observe(zoomElement)
    for (const element of measureElement.children) observer.observe(element)
    return () => observer.disconnect()
  }, [header, keep, zoom, measures, reserve])
  return level
}
