import type { ProjectSummary } from '../../../shared/api'

export function defaultProject(
  projects: readonly ProjectSummary[] | null,
  filter: string | null,
  current: string | null,
): ProjectSummary | null {
  if (!projects) return null
  const usable = (id: string | null) =>
    id ? (projects.find((project) => project.id === id && !project.problem) ?? null) : null
  const recent = projects
    .filter((project) => !project.problem)
    .reduce<ProjectSummary | null>(
      (best, project) => (best === null || (project.openedAt ?? 0) > (best.openedAt ?? 0) ? project : best),
      null,
    )
  return usable(filter) ?? usable(current) ?? recent
}
