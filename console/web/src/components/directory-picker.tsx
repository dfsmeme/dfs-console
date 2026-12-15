import {
  absolutePathHint,
  appendBrowseSegment,
  browseDirectoryPath,
  browseLeaf,
  type HostPlatform,
  hostBaseName,
  isBrowseQuery,
  parentBrowsePath,
  restartedPath,
  withTrailingSeparator,
} from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { CommandPanel } from '@dfs/ui/components/ui/command'
import { Input } from '@dfs/ui/components/ui/input'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import {
  AppWindow,
  CircleAlert,
  CircleCheck,
  CornerLeftUp,
  FileText,
  Folder,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  HardDrive,
  House,
  Info,
  MapPin,
  Monitor,
  RotateCcw,
  Video,
} from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { KbdHint } from '@/components/key-hint'
import { defaultHighlight, filterBrowseEntries, tabCompletion } from '@/lib/browse-path'
import {
  browsePlaces,
  checkDirectory,
  closeDirectoryPicker,
  makeDirectory,
  type PickerRequest,
  pageIsLocal,
  pickWithSystemDialog,
  useOpenDirectoryPicker,
} from '@/lib/directory-picker'
import { browse, useCachedProjectList } from '@/lib/projects'
import type {
  BrowsePlace,
  BrowsePlacesResponse,
  BrowseResponse,
  DirectoryCheckResponse,
  DirectoryPurpose,
} from '../../../shared/api'
import { platformOfHome, tildePath } from '../../../shared/home-path'
import { directoryPickerCopy } from '../copy/components/directory-picker/directory-picker'
import { useCopy } from '../lib/language'
import {
  PaletteDialog,
  PaletteFooter,
  PaletteGroupLabel,
  PaletteHeader,
  PaletteInput,
  PaletteItem,
  primaryModifierLabel,
} from './projects/palette'

type Listing = { path: string; result: BrowseResponse } | null

function useListing(directory: string) {
  const [listing, setListing] = useState<Listing>(null)
  const [pending, setPending] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    if (!directory || reload < 0) return
    let cancelled = false
    setPending(true)
    const timer = setTimeout(() => {
      browse(directory)
        .then((result) => {
          if (!cancelled) setListing({ path: directory, result })
        })
        .catch((error: Error) => {
          if (!cancelled) setListing({ path: directory, result: { ok: false, error: error.message } })
        })
        .finally(() => {
          if (!cancelled) setPending(false)
        })
    }, 80)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [directory, reload])
  return { listing, pending, refresh: () => setReload((value) => value + 1) }
}

function usePlaces() {
  const [places, setPlaces] = useState<BrowsePlacesResponse | null>(null)
  useEffect(() => {
    let cancelled = false
    browsePlaces()
      .then((result) => {
        if (!cancelled) setPlaces(result)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return places
}

function useCheck(target: string, purpose: DirectoryPurpose) {
  const [check, setCheck] = useState<{ target: string; result: DirectoryCheckResponse } | null>(null)
  useEffect(() => {
    if (!target) return
    let cancelled = false
    const timer = setTimeout(() => {
      checkDirectory(target, purpose)
        .then((result) => {
          if (!cancelled) setCheck({ target, result })
        })
        .catch((error: Error) => {
          if (!cancelled) setCheck({ target, result: { ok: false, error: error.message } })
        })
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [target, purpose])
  return check?.target === target ? check.result : null
}

const PLACE_ICONS: Record<BrowsePlace['kind'] | 'current' | 'default', ReactNode> = {
  home: <House />,
  desktop: <Monitor />,
  documents: <FileText />,
  videos: <Video />,
  drive: <HardDrive />,
  current: <MapPin />,
  default: <RotateCcw />,
}

interface PlaceRow {
  key: string
  kind: keyof typeof PLACE_ICONS
  label: string
  path: string
}

function NoteLine({ tone, text }: { tone: 'ok' | 'info' | 'warning' | 'error'; text: string }) {
  const Icon = tone === 'ok' ? CircleCheck : tone === 'info' ? Info : CircleAlert
  return (
    <li
      className={cn(
        'flex items-start gap-1.5',
        tone === 'error' ? 'text-destructive-foreground' : tone === 'warning' ? 'text-warning-foreground' : '',
        tone === 'ok' ? 'text-success-foreground' : '',
        tone === 'info' ? 'text-muted-foreground' : '',
      )}
    >
      <Icon className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 break-words">
        <ErrorText text={text} />
      </span>
    </li>
  )
}

export interface DirectoryPickerPanelProps extends Omit<PickerRequest, 'onPick'> {
  onPick: (path: string) => Promise<string | null> | string | null | undefined
  onCancel: () => void
  onBack?: () => void
}

export function DirectoryPickerPanel({
  title,
  purpose,
  confirmLabel,
  start,
  current,
  defaultPath,
  onPick,
  onCancel,
  onBack,
}: DirectoryPickerPanelProps) {
  const copy = useCopy(directoryPickerCopy)
  const home = useCachedProjectList()?.home ?? null
  const places = usePlaces()
  const platform: HostPlatform = places?.platform ?? platformOfHome(home)
  const shown = (path: string) => tildePath(path, places?.home ?? home)
  const initial = start ? withTrailingSeparator(shown(start), platform) : `~${platform === 'win32' ? '\\' : '/'}`
  const [query, setQuery] = useState(initial)
  const [highlighted, setHighlighted] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [naming, setNaming] = useState<string | null>(null)
  const [nativeBusy, setNativeBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const browsing = isBrowseQuery(query, platform)
  const directory = browsing ? browseDirectoryPath(query, platform) : ''
  const leaf = browsing ? browseLeaf(query, platform) : ''
  const { listing, pending, refresh } = useListing(directory)
  const listed = listing?.path === directory ? listing.result : null
  const entries = listed?.ok ? filterBrowseEntries(listed.entries, leaf) : []
  const resolvedDir = listed?.ok ? listed.dir : null
  const up = directory ? parentBrowsePath(directory, resolvedDir, platform) : null
  const rows = [...(up ? [{ kind: 'up' as const }] : []), ...entries.map((entry) => ({ kind: 'dir' as const, entry }))]
  const exact = leaf ? entries.find((entry) => entry.name === leaf) : null
  const target = !browsing ? '' : leaf === '' ? (resolvedDir ?? directory) : (exact?.path ?? query.trim())
  const check = useCheck(target, purpose)
  const usable = Boolean(check?.ok && check.usable)
  const highlightIndex = defaultHighlight(highlighted, {
    listed: Boolean(listed?.ok),
    up: Boolean(up),
    filtered: leaf !== '',
    entries: entries.length,
    insideVideo: false,
  })
  const hasHighlight = highlightIndex >= 0 && highlightIndex < rows.length
  const modifier = primaryModifierLabel()
  const native = Boolean(places?.native && pageIsLocal())

  const placeRows = useMemo(() => {
    const list: PlaceRow[] = []
    const label = (kind: BrowsePlace['kind'], path: string) =>
      kind === 'drive' ? path : kind === 'home' ? copy.home : copy[kind]
    for (const place of places?.places.filter((item) => item.kind !== 'drive') ?? []) {
      list.push({
        key: `${place.kind}:${place.path}`,
        kind: place.kind,
        label: label(place.kind, place.path),
        path: place.path,
      })
    }
    if (current) list.push({ key: 'current', kind: 'current', label: copy.current, path: current })
    if (defaultPath && defaultPath !== current)
      list.push({ key: 'default', kind: 'default', label: copy.defaultPlace, path: defaultPath })
    return list
  }, [places, current, defaultPath, copy])
  const drives = places?.places.filter((item) => item.kind === 'drive') ?? []

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])

  const change = (next: string) => {
    setQuery(restartedPath(next, platform))
    setHighlighted(-1)
    setError(null)
  }

  const goTo = (path: string) => {
    change(withTrailingSeparator(shown(path), platform))
    inputRef.current?.focus()
  }

  const descend = (index: number) => {
    const row = rows[index]
    if (!row) return
    if (row.kind === 'up' && up) change(up)
    else if (row.kind === 'dir') change(appendBrowseSegment(query, row.entry.name, platform))
    inputRef.current?.focus()
  }

  const confirm = async () => {
    if (!check?.ok || !check.usable || busy) return
    setBusy(true)
    setError(null)
    try {
      const problem = await onPick(check.path)
      if (problem) setError(problem)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const createFolder = async () => {
    if (naming === null || !resolvedDir) return
    const result = await makeDirectory(resolvedDir, naming).catch((caught: Error) => ({
      ok: false as const,
      error: caught.message,
    }))
    if (!result.ok) {
      setError(result.error)
      return
    }
    setNaming(null)
    refresh()
    goTo(result.path)
  }

  const systemPick = async () => {
    setNativeBusy(true)
    setError(null)
    try {
      const result = await pickWithSystemDialog(resolvedDir)
      if (!result.ok) setError(result.error)
      else if (result.path) goTo(result.path)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setNativeBusy(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.metaKey || event.ctrlKey) void confirm()
      else if (hasHighlight) descend(highlightIndex)
      else void confirm()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlighted((index) => Math.min(index + 1, rows.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlighted((index) => Math.max(index - 1, -1))
    } else if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault()
      if (hasHighlight) {
        descend(highlightIndex)
        return
      }
      const completion = tabCompletion(entries, leaf)
      if (completion?.complete) change(appendBrowseSegment(query, completion.name, platform))
      else if (completion) change(`${directory}${completion.name}`)
    }
  }

  const status = !browsing ? (
    <p className="px-2 py-3 text-muted-foreground text-sm">{copy.pathHint(absolutePathHint(platform))}</p>
  ) : listed && !listed.ok ? (
    <p className="px-2 py-3 text-muted-foreground text-sm">
      <ErrorText text={listed.error} />
    </p>
  ) : !listed && pending ? (
    <p role="status" className="px-2 py-3 text-muted-foreground text-sm">
      {copy.reading}
    </p>
  ) : null

  const placeButton = (row: { key: string; icon: ReactNode; label: string; path: string }) => (
    <button
      key={row.key}
      type="button"
      title={shown(row.path)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => goTo(row.path)}
      className={cn(
        'flex min-h-8 shrink-0 items-center gap-2 rounded-sm px-2 py-1 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent sm:w-full [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground',
        'max-sm:rounded-full max-sm:border max-sm:bg-background max-sm:px-3 max-sm:text-xs',
      )}
      data-picker-place={row.key}
    >
      {row.icon}
      <span className="truncate">{row.label}</span>
    </button>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-directory-picker={purpose}>
      <PaletteHeader title={title} onBack={onBack} />
      <PaletteInput
        inputRef={inputRef}
        startAddon={<FolderOpen />}
        placeholder={copy.pathHint(absolutePathHint(platform))}
        aria-label={copy.path}
        value={query}
        onChange={(event) => change(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      <nav className="flex gap-1.5 overflow-x-auto px-3 pb-2 [scrollbar-width:none] sm:hidden" aria-label={copy.places}>
        {placeRows.map((row) => placeButton({ ...row, icon: PLACE_ICONS[row.kind] }))}
        {drives.map((drive) =>
          placeButton({ key: `drive:${drive.path}`, icon: PLACE_ICONS.drive, label: drive.path, path: drive.path }),
        )}
      </nav>
      <CommandPanel className="flex min-h-48 flex-1">
        <nav
          aria-label={copy.places}
          className="hidden w-44 shrink-0 flex-col gap-0.5 overflow-y-auto border-e p-2 sm:flex"
        >
          {placeRows.map((row) => placeButton({ ...row, icon: PLACE_ICONS[row.kind] }))}
          {drives.length ? <PaletteGroupLabel>{copy.drives}</PaletteGroupLabel> : null}
          {drives.map((drive) =>
            placeButton({
              key: `drive:${drive.path}`,
              icon: PLACE_ICONS.drive,
              label: drive.path === '/' ? '/' : hostBaseName(drive.path, platform),
              path: drive.path,
            }),
          )}
        </nav>
        <ScrollArea className="min-w-0 flex-1" overscrollContain scrollFade>
          <div className="p-2">
            {status}
            {rows.length > 0 ? (
              <div role="listbox" aria-label={copy.folders}>
                {rows.map((row, index) =>
                  row.kind === 'up' ? (
                    <PaletteItem
                      key="up"
                      active={index === highlightIndex}
                      icon={<CornerLeftUp />}
                      title=".."
                      onHover={() => setHighlighted(index)}
                      onSelect={() => descend(index)}
                    />
                  ) : (
                    <PaletteItem
                      key={row.entry.path}
                      active={index === highlightIndex}
                      icon={row.entry.video ? <FolderKanban className="text-foreground!" /> : <Folder />}
                      title={row.entry.name}
                      description={row.entry.video ? copy.videoRepo : undefined}
                      onHover={() => setHighlighted(index)}
                      onSelect={() => descend(index)}
                    />
                  ),
                )}
              </div>
            ) : null}
            {entries.length === 0 && listed?.ok && !status ? (
              <p className="px-2 py-3 text-muted-foreground text-sm" data-browse-empty>
                {leaf ? copy.noMatch : copy.noSub}
              </p>
            ) : null}
            {listed?.ok && listed.truncated ? (
              <p className="px-2 py-2 text-muted-foreground text-xs">{copy.firstThousand}</p>
            ) : null}
          </div>
        </ScrollArea>
      </CommandPanel>
      <div className="border-t px-4 py-2.5 text-xs" aria-live="polite" data-picker-check>
        {target ? (
          <p className="mb-1 truncate font-mono text-foreground" title={shown(check?.ok ? check.path : target)}>
            {shown(check?.ok ? check.path : target)}
          </p>
        ) : null}
        {!target ? null : !check ? (
          <p className="text-muted-foreground">{copy.checking}</p>
        ) : !check.ok ? (
          <ul>
            <NoteLine tone="error" text={check.error} />
          </ul>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {check.notes.map((note) => (
              <NoteLine key={note.text} tone={note.tone} text={note.text} />
            ))}
          </ul>
        )}
        {error ? (
          <p role="alert" className="mt-1 text-destructive-foreground">
            <ErrorText text={error} />
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2.5">
        {naming !== null ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void createFolder()
            }}
          >
            <Input
              autoFocus
              size="sm"
              value={naming}
              aria-label={copy.folderName}
              placeholder={copy.folderName}
              onChange={(event) => setNaming(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  setNaming(null)
                }
              }}
              className="min-w-0 flex-1"
            />
            <Button type="submit" size="sm" disabled={!naming.trim()}>
              {copy.create}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(null)}>
              {copy.cancel}
            </Button>
          </form>
        ) : (
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={!resolvedDir}
              onClick={() => setNaming('')}
              data-picker-new-folder
            >
              <FolderPlus />
              {copy.newFolder}
            </Button>
            {native ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={nativeBusy}
                onClick={() => void systemPick()}
                data-picker-native
              >
                {nativeBusy ? <Spinner /> : <AppWindow />}
                {nativeBusy ? copy.systemWaiting : copy.system}
              </Button>
            ) : null}
            <div className="ms-auto flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={onCancel}>
                {copy.cancel}
              </Button>
              <Button size="sm" disabled={!usable || busy} onClick={() => void confirm()} data-picker-confirm>
                {busy ? <Spinner /> : null}
                {confirmLabel}
              </Button>
            </div>
          </>
        )}
      </div>
      <PaletteFooter>
        {hasHighlight ? <KbdHint keys={['Enter']} label={copy.enter} /> : null}
        <KbdHint keys={[hasHighlight ? `${modifier} Enter` : 'Enter']} label={copy.choose} />
        <KbdHint keys={['Tab']} label={hasHighlight ? copy.enter : copy.complete} />
      </PaletteFooter>
    </div>
  )
}

export function DirectoryPickerHost() {
  const request = useOpenDirectoryPicker()
  return (
    <PaletteDialog
      open={request !== null}
      title={request?.title ?? ''}
      onOpenChange={(next) => {
        if (!next) closeDirectoryPicker(null)
      }}
      wide
      data-directory-picker-dialog
    >
      {request ? (
        <DirectoryPickerPanel
          key={request.id}
          {...request}
          onCancel={() => closeDirectoryPicker(null)}
          onPick={async (path) => {
            const problem = request.onPick ? await request.onPick(path) : null
            if (!problem) closeDirectoryPicker(path)
            return problem
          }}
        />
      ) : null}
    </PaletteDialog>
  )
}
