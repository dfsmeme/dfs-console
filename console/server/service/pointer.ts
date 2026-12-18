import { lstatSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export type PointerName = 'current' | 'previous'

export type PointerStyle = 'link' | 'file'

export const VERSION_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/

export function pointerStyle(platform: string = process.platform): PointerStyle {
  return platform === 'win32' ? 'file' : 'link'
}

export function readPointer(prefix: string, name: PointerName, style: PointerStyle = pointerStyle()) {
  const path = join(prefix, name)
  try {
    if (style === 'link') return lstatSync(path).isSymbolicLink() ? basename(readlinkSync(path)) : null
    const value = readFileSync(path, 'utf8').trim()
    return VERSION_NAME.test(value) ? value : null
  } catch {
    return null
  }
}

export function writePointer(
  prefix: string,
  name: PointerName,
  version: string | null,
  style: PointerStyle = pointerStyle(),
) {
  const path = join(prefix, name)
  if (!version) {
    rmSync(path, { force: true })
    return
  }
  if (!VERSION_NAME.test(version)) throw new Error(version)
  const temp = `${path}.${process.pid}.tmp`
  rmSync(temp, { force: true })
  if (style === 'link') symlinkSync(join('versions', version), temp)
  else writeFileSync(temp, `${version}\r\n`)
  renameSync(temp, path)
}

export function pointedDir(prefix: string, name: PointerName, style: PointerStyle = pointerStyle()) {
  const version = readPointer(prefix, name, style)
  return version ? join(prefix, 'versions', version) : null
}

export function currentDir(prefix: string, style: PointerStyle = pointerStyle()) {
  return style === 'link' ? join(prefix, 'current') : (pointedDir(prefix, 'current', style) ?? join(prefix, 'current'))
}
