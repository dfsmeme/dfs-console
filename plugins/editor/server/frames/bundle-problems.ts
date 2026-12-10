import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { bundleProblemsCopy } from '../copy/frames/bundle-problems.ts'
import type { BundleProblem, WorkerFailure } from './protocol.ts'

const MESSAGE_LIMIT = 1000
const MAX_PROBLEMS = 10
const ESBUILD_LINE = /^(.+?):(\d+):(\d+): ERROR: (.+)$/
const LOADER_PREFIX = /^Module build failed \(from [^)]*\):\s*/

type Fields = Record<string, unknown>

function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null
}

function numberOr(value: unknown, fallback: number | null) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function relativeTo(remotionDir: string, file: string) {
  const prefix = remotionDir.endsWith(path.sep) ? remotionDir : `${remotionDir}${path.sep}`
  return file.startsWith(prefix) ? file.slice(prefix.length).split(path.sep).join('/') : file
}

function cleanMessage(message: string, remotionDir: string) {
  const relative = message.replace(LOADER_PREFIX, '').split(`${remotionDir}${path.sep}`).join('').trim()
  return relative.length > MESSAGE_LIMIT ? `${relative.slice(0, MESSAGE_LIMIT)}…` : relative
}

function esbuildProblems(error: Fields, remotionDir: string): BundleProblem[] {
  const inner = isRecord(error.error) ? error.error : null
  const list = inner && Array.isArray(inner.errors) ? inner.errors : []
  return list.filter(isRecord).map((entry) => {
    const location = isRecord(entry.location) ? entry.location : {}
    const file = typeof location.file === 'string' ? relativeTo(remotionDir, location.file) : null
    const column = numberOr(location.column, null)
    return {
      file,
      line: numberOr(location.line, null),
      column: column === null ? null : column + 1,
      message: cleanMessage(typeof entry.text === 'string' ? entry.text : String(entry.text), remotionDir),
    }
  })
}

function webpackProblem(error: Fields, remotionDir: string): BundleProblem {
  const module = isRecord(error.module) ? error.module : {}
  const resource = typeof module.resource === 'string' ? module.resource : null
  const fileField = typeof error.file === 'string' ? error.file : null
  const loc = isRecord(error.loc) ? error.loc : {}
  const start = isRecord(loc.start) ? loc.start : loc
  const column = numberOr(start.column, null)
  const file = resource ?? fileField
  return {
    file: file ? relativeTo(remotionDir, file) : null,
    line: numberOr(start.line, null),
    column: column === null ? null : column + 1,
    message: cleanMessage(typeof error.message === 'string' ? error.message : String(error), remotionDir),
  }
}

export function problemsFromMessage(message: string, remotionDir: string): BundleProblem[] {
  const found: BundleProblem[] = []
  for (const line of message.split('\n')) {
    const match = ESBUILD_LINE.exec(line.trim())
    if (!match) continue
    found.push({
      file: relativeTo(remotionDir, match[1]),
      line: Number(match[2]),
      column: Number(match[3]) + 1,
      message: cleanMessage(match[4], remotionDir),
    })
  }
  if (found.length) return found.slice(0, MAX_PROBLEMS)
  return [{ file: null, line: null, column: null, message: cleanMessage(message, remotionDir) }]
}

export function bundleProblems(errors: readonly unknown[], remotionDir: string): BundleProblem[] {
  const problems: BundleProblem[] = []
  for (const error of errors) {
    if (!isRecord(error)) {
      problems.push({ file: null, line: null, column: null, message: cleanMessage(String(error), remotionDir) })
      continue
    }
    const fromEsbuild = esbuildProblems(error, remotionDir)
    if (fromEsbuild.length) problems.push(...fromEsbuild)
    else problems.push(webpackProblem(error, remotionDir))
  }
  return problems.slice(0, MAX_PROBLEMS)
}

export function formatProblem(problem: BundleProblem) {
  const where = problem.file
    ? [problem.file, problem.line, problem.column].filter((part) => part !== null).join(':')
    : null
  return where ? `${where} ${problem.message}` : problem.message
}

export function describeFailure(failure: WorkerFailure) {
  if (failure.kind !== 'bundle') return failure.message
  const lines = failure.problems.map((problem) => `- ${formatProblem(problem)}`)
  return [copyOf(bundleProblemsCopy).fixFirst(failure.message), ...lines].join('\n')
}
