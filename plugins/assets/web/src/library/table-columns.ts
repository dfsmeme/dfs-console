export interface TableColumns {
  kindLabel: boolean
  duration: boolean
  resolution: boolean
  added: boolean
  project: boolean
}

const FULL_WIDTH = 880
const WITHOUT_PROJECT = 720
const WITHOUT_RESOLUTION = 608
const WITHOUT_DURATION = 544

export function tableColumns(width: number, showProject: boolean): TableColumns {
  return {
    kindLabel: width >= WITHOUT_DURATION,
    duration: width >= WITHOUT_RESOLUTION,
    resolution: width >= WITHOUT_PROJECT,
    added: width >= WITHOUT_DURATION,
    project: showProject && width >= FULL_WIDTH,
  }
}

export function columnCount(columns: TableColumns) {
  const optional = [columns.duration, columns.resolution, columns.added, columns.project].filter(Boolean).length
  return 5 + optional
}
