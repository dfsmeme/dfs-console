import { Button } from '@dfs/ui/components/ui/button'
import { FolderKanban, Moon, TriangleAlert } from 'lucide-react'
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ThemeToggle } from '@/components/theme-toggle'
import { ToneBadge } from '@/components/tone'
import { useEngineChoice } from '@/engines/choose-engine'
import { embedded, useWindowBarStyle } from '@/lib/host'
import type { AnyComposition } from '@/remotion/internals'
import { CompositionFaceCopy, CompositionSelect } from './composition-select'
import { ActionButton, type HeaderAction, type HeaderHint, MoreButtonCopy, MoreMenu } from './header-actions'
import {
  actionLayout,
  fitHeader,
  HEADER_GAP,
  type HeaderFit,
  type HeaderWidths,
  type HintFace,
  headerGroups,
  ROOMY,
  sameFit,
} from './header-fit'
import type { StatusLevel } from './status'

export interface HeaderComposition {
  compositions: AnyComposition[]
  value: string
  onChange: (id: string) => void
}

function readWidths(bar: HTMLElement, ids: readonly string[], menu: boolean): HeaderWidths {
  const width = (element: Element) => element.getBoundingClientRect().width
  const one = (name: string) => {
    const element = bar.querySelector(`[data-fit="${name}"]`)
    return element ? width(element) : null
  }
  const byId = (name: string) =>
    new Map(
      [...bar.querySelectorAll<HTMLElement>(`[data-fit="${name}"]`)].map((element) => [
        element.dataset.fitId,
        width(element),
      ]),
    )
  const labels = byId('action-label')
  const icons = byId('action-icon')
  const full = one('composition-full')
  const named = one('composition-named')
  const meta = one('frame-meta')
  const statusFull = one('status-full')
  const statusBrief = one('status-brief')
  const statusIcon = one('status-icon')
  return {
    title: one('title'),
    composition: full !== null && named !== null ? { full, named } : null,
    status:
      meta !== null || statusFull !== null
        ? {
            full: (statusFull ?? 0) + (meta ?? 0) + (meta !== null && statusFull !== null ? HEADER_GAP : 0),
            brief: statusBrief ?? 0,
            icon: statusIcon ?? 0,
          }
        : null,
    hints: [...bar.querySelectorAll('[data-fit="hint"]')].map((element) => {
      const [text, icon] = [...element.children].map(width)
      return { text: text ?? 0, icon: icon ?? 0 }
    }),
    actions: ids.map((id) => ({ label: labels.get(id) ?? 0, icon: icons.get(id) ?? 0 })),
    more: one('more') ?? 0,
    menu,
    trailing: [...bar.querySelectorAll('[data-fit="trailing"]')].map(width),
  }
}

const OBSERVED = '[data-fit]'

function useHeaderFit(actions: readonly HeaderAction[], menu: boolean) {
  const header = useRef<HTMLElement>(null)
  const [fit, setFit] = useState<HeaderFit>(ROOMY)
  const latest = useRef({ actions, menu })
  latest.current = { actions, menu }
  const apply = useCallback((sync: boolean) => {
    const bar = header.current
    if (!bar) return
    const style = getComputedStyle(bar)
    const space = bar.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    const { actions: list, menu: always } = latest.current
    const next = fitHeader(
      space,
      readWidths(
        bar,
        list.map((action) => action.id),
        always,
      ),
      list.map((action) => action.rank),
    )
    const update = () => setFit((current) => (sameFit(current, next) ? current : next))
    if (sync) flushSync(update)
    else update()
  }, [])
  useLayoutEffect(() => apply(false))
  useLayoutEffect(() => {
    const bar = header.current
    if (!bar) return
    let live = true
    const resize = new ResizeObserver(() => {
      if (live) apply(true)
    })
    const observed = new Set<Element>()
    const watch = () => {
      for (const element of observed) {
        if (element.isConnected) continue
        resize.unobserve(element)
        observed.delete(element)
      }
      for (const element of [bar, ...bar.querySelectorAll(OBSERVED)]) {
        if (observed.has(element)) continue
        observed.add(element)
        resize.observe(element)
      }
    }
    watch()
    const mutation = new MutationObserver(() => {
      if (!live) return
      watch()
      apply(true)
    })
    mutation.observe(bar, { childList: true, subtree: true })
    const again = () => {
      if (live) apply(false)
    }
    const fonts = document.fonts ?? null
    void fonts?.ready.then(again)
    fonts?.addEventListener('loadingdone', again)
    return () => {
      live = false
      resize.disconnect()
      mutation.disconnect()
      fonts?.removeEventListener('loadingdone', again)
    }
  }, [apply])
  return { header, fit }
}

function ProjectTitle({ name, repoDir, fit }: { name: string; repoDir?: string; fit?: boolean }) {
  return (
    <h1
      className="flex min-w-0 shrink-0 items-center gap-2 font-heading font-medium text-sm"
      title={repoDir}
      data-fit={fit ? 'title' : undefined}
    >
      <FolderKanban className="size-4 shrink-0 text-muted-foreground" />
      <span className="max-w-48 truncate" data-testid={fit ? undefined : 'project-name'}>
        {name}
      </span>
    </h1>
  )
}

function HintBadge({ hint, face, live }: { hint: HeaderHint; face: HintFace; live?: boolean }) {
  const icon = face === 'icon'
  return (
    <ToneBadge
      tone="warning"
      className={icon ? 'shrink-0' : 'min-w-0 shrink-[100] justify-start'}
      title={live ? hint.title : undefined}
      role={icon ? 'img' : undefined}
      aria-label={icon ? hint.text : undefined}
      data-testid={live ? hint.testId : undefined}
    >
      {icon ? <TriangleAlert /> : <span className="truncate">{hint.text}</span>}
    </ToneBadge>
  )
}

export function EditorHeader({
  project,
  composition,
  status,
  hints,
  actions: tools,
}: {
  project: { name: string; repoDir: string }
  composition: HeaderComposition | null
  status: (level: StatusLevel) => ReactNode
  hints: readonly HeaderHint[]
  actions: readonly HeaderAction[]
}) {
  const choice = useEngineChoice()
  const { row: actions, menu } = headerGroups(choice.action ? [...tools, choice.action] : tools)
  const { header, fit } = useHeaderFit(actions, menu.length > 0)
  const barStyle = useWindowBarStyle()
  const { step } = fit
  const layout = actionLayout(
    step,
    actions.map((action) => action.rank),
  )
  const inline = actions.filter((_, index) => layout[index]?.inline)
  const buttons = (main: boolean) =>
    inline
      .filter((action) => (action.place === 'main') === main)
      .map((action) => (
        <ActionButton key={action.id} action={action} labeled={layout[actions.indexOf(action)]?.labeled ?? false} />
      ))
  const folded = actions.filter((_, index) => !layout[index]?.inline)
  const tucked = step.hints === 'menu' ? hints : []
  return (
    <header
      ref={header}
      className="relative flex h-12 shrink-0 items-center gap-1.5 overflow-hidden border-b bg-background px-4"
      style={barStyle}
      data-testid="editor-header"
      data-fit-step={step.name}
    >
      {!embedded && step.title ? <ProjectTitle name={project.name} repoDir={project.repoDir} /> : null}
      <div className="relative -mx-1 flex min-w-0 flex-1 items-center gap-1.5 self-stretch overflow-hidden px-1">
        {composition ? (
          <CompositionSelect
            compositions={composition.compositions}
            value={composition.value}
            face={step.composition}
            onChange={composition.onChange}
          />
        ) : null}
        {status(step.status)}
        {step.hints === 'menu'
          ? null
          : hints.map((hint) => <HintBadge key={hint.key} hint={hint} face={step.hints} live />)}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {buttons(false)}
        {folded.length + menu.length + tucked.length > 0 ? <MoreMenu groups={[folded, menu]} hints={tucked} /> : null}
        {buttons(true)}
        <ThemeToggle />
      </div>
      <div aria-hidden inert className="pointer-events-none invisible absolute top-0 left-0 h-0 w-0 overflow-hidden">
        <div className="absolute top-0 left-0 flex w-max flex-col items-start">
          {embedded ? null : <ProjectTitle name={project.name} fit />}
          {composition ? (
            <>
              <CompositionFaceCopy compositions={composition.compositions} value={composition.value} face="full" />
              <CompositionFaceCopy compositions={composition.compositions} value={composition.value} face="named" />
            </>
          ) : null}
          {hints.map((hint) => (
            <div key={hint.key} className="flex w-max" data-fit="hint">
              <HintBadge hint={hint} face="text" />
              <HintBadge hint={hint} face="icon" />
            </div>
          ))}
          {actions.map((action) => (
            <ActionButton key={`${action.id}-label`} action={action} labeled fit="action-label" />
          ))}
          {actions.map((action) => (
            <ActionButton key={`${action.id}-icon`} action={action} labeled={false} fit="action-icon" />
          ))}
          <MoreButtonCopy />
          {embedded ? null : (
            <Button variant="ghost" size="icon-sm" tabIndex={-1} data-fit="trailing">
              <Moon />
            </Button>
          )}
        </div>
      </div>
      {choice.dialog}
    </header>
  )
}
