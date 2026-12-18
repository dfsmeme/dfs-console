import { REMOTE_SCOPES } from '../../shared/api.ts'
import type { GrantedProjectMessage } from './protocol.ts'

function validProjects(projects: GrantedProjectMessage[]) {
  if (!Array.isArray(projects)) return false
  const seen = new Set<string>()
  for (const project of projects) {
    if (
      typeof project?.projectId !== 'string' ||
      !project.projectId ||
      seen.has(project.projectId) ||
      typeof project.name !== 'string' ||
      !Array.isArray(project.scopes) ||
      !project.scopes.every((scope) => REMOTE_SCOPES.includes(scope)) ||
      !Number.isSafeInteger(project.generation) ||
      project.generation < 1 ||
      !Number.isSafeInteger(project.firstGeneration) ||
      project.firstGeneration < 1 ||
      project.firstGeneration > project.generation ||
      !Number.isSafeInteger(project.expiresAt)
    )
      return false
    seen.add(project.projectId)
  }

  return true
}

export class ProjectListSync {
  #highestSequence = 0
  #ready = false

  get ready() {
    return this.#ready
  }

  update(sequence: number | undefined, projects: GrantedProjectMessage[], accept: () => boolean) {
    const numbered = sequence !== undefined && Number.isSafeInteger(sequence) && sequence > 0
    const legacy = sequence === undefined && this.#highestSequence === 0
    if (numbered) {
      if (sequence <= this.#highestSequence) return 'older'
      this.#highestSequence = sequence
    }
    this.#ready = (numbered || legacy) && validProjects(projects) && accept()
    return this.#ready ? 'accepted' : 'uncertain'
  }
}
