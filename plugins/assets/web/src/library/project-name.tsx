import { originText, projectText, REMOVED_PROJECT, UNKNOWN_PROJECT_HINT } from '../../../shared/project-text'

export { originText }

export function projectHint(name: string, dir: string | null) {
  return dir ? `${name} · ${dir}` : name
}

export function projectTitle(name: string | null, dir: string | null, namesKnown: boolean) {
  if (name) return projectHint(name, dir)
  return namesKnown ? REMOVED_PROJECT() : UNKNOWN_PROJECT_HINT()
}

export function unnamedProjectTitle(name: string | null, namesKnown: boolean) {
  return name || namesKnown ? undefined : UNKNOWN_PROJECT_HINT()
}

export function ProjectNameText({
  name,
  dir,
  namesKnown,
}: {
  name: string | null
  dir: string | null
  namesKnown: boolean
}) {
  return (
    <span title={projectTitle(name, dir, namesKnown)} data-project-name>
      {projectText(name, namesKnown)}
      {name && dir ? <span className="font-normal text-muted-foreground"> · {dir}</span> : null}
    </span>
  )
}
