export const NAME_MIN_WIDTH = 200
export const OPENED_WIDTH = 128
export const THREADS_WIDTH = 96
export const ACTIONS_WIDTH = 112
export const DIR_SHARE = 0.44

export interface ProjectTableLayout {
  dir: boolean
  threads: boolean
  opened: boolean
}

const STEPS: ProjectTableLayout[] = [
  { dir: true, threads: true, opened: true },
  { dir: false, threads: true, opened: true },
  { dir: false, threads: false, opened: true },
  { dir: false, threads: false, opened: false },
]

export const NARROW_TABLE = STEPS[STEPS.length - 1] as ProjectTableLayout

export function nameWidth(width: number, layout: ProjectTableLayout) {
  const dir = layout.dir ? DIR_SHARE * width : 0
  const opened = layout.opened ? OPENED_WIDTH : 0
  const threads = layout.threads ? THREADS_WIDTH : 0
  return width - ACTIONS_WIDTH - dir - threads - opened
}

export function projectTableLayout(width: number | null, mobile: boolean): ProjectTableLayout {
  if (mobile) return NARROW_TABLE
  if (width === null) return STEPS[0] as ProjectTableLayout
  return STEPS.find((layout) => nameWidth(width, layout) >= NAME_MIN_WIDTH) ?? NARROW_TABLE
}

export function showsHeader(layout: ProjectTableLayout) {
  return layout.dir || layout.threads || layout.opened
}
