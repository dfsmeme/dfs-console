import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { readPackageVersion, VERSION_FILE, versionDirName } from '../service/install.ts'
import { type PointerName, pointerStyle, readPointer } from '../service/pointer.ts'
import type { ServerLayout } from './layout.ts'
import { needsHandoff, type SwitchRecord } from './switch-record.ts'

export function pointsTo(layout: ServerLayout, name: PointerName, release: string) {
  const { prefix } = layout
  const style = pointerStyle(layout.platform)
  const path = join(prefix, name)
  const target = join(prefix, 'versions', release)
  if (style === 'file' && !lstatSync(path).isFile()) return false
  if (readPointer(prefix, name, style) !== release || !lstatSync(target).isDirectory()) return false
  return style === 'file' || realpathSync(path) === realpathSync(target)
}

export function packageIssue(dir: string, release: string, expected: ServerLayout) {
  try {
    if (!lstatSync(dir).isDirectory() || !lstatSync(join(dir, VERSION_FILE)).isFile()) return dir
    const version = readPackageVersion(dir)
    if (version.name !== 'dfs-console-server' || versionDirName(version) !== release) return dir
    if (
      !['linux', 'darwin', 'win32'].includes(version.platform) ||
      !['x64', 'arm64'].includes(version.arch) ||
      !['personal', 'release'].includes(version.edition)
    )
      return dir
    if (
      version.platform !== expected.platform ||
      version.arch !== expected.arch ||
      version.edition !== expected.edition
    )
      return `${version.platform}/${version.arch}/${version.edition} ≠ ${expected.platform}/${expected.arch}/${expected.edition}`
    return null
  } catch {
    return dir
  }
}

export function recoveryPosition(layout: ServerLayout, record: SwitchRecord) {
  try {
    if (layout.release !== record.from && layout.release !== record.to) return null
    const versions = join(layout.prefix, 'versions')
    if (
      !lstatSync(versions).isDirectory() ||
      realpathSync(layout.packageRoot) !== realpathSync(join(versions, layout.release))
    )
      return null
    if (packageIssue(join(versions, record.fromDir), record.from, layout)) return null
    if (pointsTo(layout, 'current', record.fromDir)) return 'original'
    if (!pointsTo(layout, 'current', record.toDir) || !pointsTo(layout, 'previous', record.fromDir)) return null
    if (packageIssue(join(versions, record.toDir), record.to, layout)) return null
    return 'candidate'
  } catch {
    return null
  }
}

export function matchesTarget(layout: ServerLayout | undefined, record: SwitchRecord | null, serving = false) {
  if (record?.step !== 'switched' && record?.step !== 'verified') return true
  if (!layout) return false
  try {
    const versions = join(layout.prefix, 'versions')
    if (!lstatSync(versions).isDirectory()) return false
    if (!pointsTo(layout, 'current', record.toDir) || !pointsTo(layout, 'previous', record.fromDir)) return false
    const target = join(versions, record.toDir)
    if (serving && (layout.release !== record.to || realpathSync(layout.packageRoot) !== realpathSync(target)))
      return false
    const source = join(versions, record.fromDir)
    return packageIssue(source, record.from, layout) === null && packageIssue(target, record.to, layout) === null
  } catch {
    return false
  }
}

export function cannotResume(layout: ServerLayout, record: SwitchRecord | null) {
  return needsHandoff(layout.switchFile, record) || !matchesTarget(layout, record)
}
