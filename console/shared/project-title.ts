interface TitledProject {
  name: string
  title: string | null
}

function plain(text: string) {
  return text
    .replace(/[_\s-]+/g, ' ')
    .trim()
    .toLowerCase()
}

export function shownTitle(project: TitledProject) {
  if (!project.title || plain(project.title) === plain(project.name)) return null
  return project.title
}

export function projectLabel(project: TitledProject) {
  return shownTitle(project) ?? project.name
}

export function projectHint(project: TitledProject) {
  const title = shownTitle(project)
  return title ? `${title} · ${project.name}` : project.name
}
