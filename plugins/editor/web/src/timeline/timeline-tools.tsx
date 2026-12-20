import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuCheckboxItem, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { type Language, useLanguage } from '@dfs/ui/lib/language'
import { Ellipsis } from 'lucide-react'
import { memo, type ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Hint } from '@/components/hint'
import { timelineCopy } from '../copy/timeline/timeline'

export interface TimelineTool {
  id: string
  icon: ReactNode
  label: string
  hint: string
  pressed?: boolean
  labeled?: boolean
  rank: number
  onClick: () => void
}

const BUTTON = 36
const LABELED = { zh: 108, en: 168 }
const SCAN_STATUS = 40

export function toolsPlan(
  width: number,
  tools: readonly Pick<TimelineTool, 'id' | 'rank' | 'labeled'>[],
  language: Language,
  scanning = false,
) {
  const all = new Set(tools.map((tool) => tool.id))
  const plain = tools.length * BUTTON
  const labeled = tools.filter((tool) => tool.labeled).length
  const full = plain + labeled * (LABELED[language] - BUTTON) + (scanning ? SCAN_STATUS : 0)
  if (width >= full) return { inline: all, labels: true }
  if (width >= plain) return { inline: all, labels: false }
  const room = Math.max(0, Math.floor(width / BUTTON) - 1)
  const kept = [...tools].sort((a, b) => a.rank - b.rank).slice(0, room)
  return { inline: new Set(kept.map((tool) => tool.id)), labels: false }
}

export const TimelineTools = memo(function TimelineTools({
  slot,
  tools,
  status,
}: {
  slot: HTMLElement | null
  tools: readonly TimelineTool[]
  status: ReactNode
}) {
  const language = useLanguage()
  const copy = timelineCopy[language]
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!slot) return
    const measure = () => setWidth(slot.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(slot)
    return () => observer.disconnect()
  }, [slot])
  if (!slot) return null
  const { inline, labels } = toolsPlan(width, tools, language, !!status)
  const folded = tools.filter((tool) => !inline.has(tool.id))
  return createPortal(
    <>
      {labels ? status : null}
      {tools
        .filter((tool) => inline.has(tool.id))
        .map((tool) => {
          const text = labels && tool.labeled ? tool.label : null
          return (
            <Hint key={tool.id} label={tool.hint} hidden={!!text && tool.hint === tool.label}>
              {tool.pressed === undefined ? (
                <Button
                  variant="ghost"
                  size={text ? 'sm' : 'icon-sm'}
                  className={text ? 'px-2' : undefined}
                  aria-label={tool.label}
                  onClick={tool.onClick}
                  data-testid={tool.id}
                >
                  {tool.icon}
                  {text}
                </Button>
              ) : (
                <Toggle
                  size="sm"
                  className={text ? 'px-2' : 'px-0'}
                  aria-label={tool.label}
                  pressed={tool.pressed}
                  onPressedChange={tool.onClick}
                  data-testid={tool.id}
                >
                  {tool.icon}
                  {text}
                </Toggle>
              )}
            </Hint>
          )
        })}
      {folded.length ? (
        <Menu>
          <Hint label={copy.more}>
            <MenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={copy.more} data-testid="timeline-more" />}
            >
              <Ellipsis />
            </MenuTrigger>
          </Hint>
          <MenuPopup align="end">
            {folded.map((tool) =>
              tool.pressed === undefined ? (
                <MenuItem key={tool.id} onClick={tool.onClick} data-testid={`${tool.id}-menu`}>
                  {tool.icon}
                  {tool.label}
                </MenuItem>
              ) : (
                <MenuCheckboxItem
                  key={tool.id}
                  checked={tool.pressed}
                  onCheckedChange={tool.onClick}
                  data-testid={`${tool.id}-menu`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {tool.icon}
                    <span className="truncate">{tool.label}</span>
                  </span>
                </MenuCheckboxItem>
              ),
            )}
          </MenuPopup>
        </Menu>
      ) : null}
    </>,
    slot,
  )
})
