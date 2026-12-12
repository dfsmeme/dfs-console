import type { FileKind } from '@dfs/contracts'
import { File, FileImage, FilePlay, FileText, FileVolume, Folder, FolderOpen, type LucideIcon } from 'lucide-react'

const ICONS: Record<FileKind, LucideIcon> = {
  video: FilePlay,
  audio: FileVolume,
  image: FileImage,
  text: FileText,
  other: File,
}

export const FILE_KIND_ICON_NAMES: Record<FileKind, string> = {
  video: 'file-play',
  audio: 'file-volume',
  image: 'file-image',
  text: 'file-text',
  other: 'file',
}

export function fileKindIcon(kind: FileKind | 'dir', open = false): LucideIcon {
  if (kind === 'dir') return open ? FolderOpen : Folder
  return ICONS[kind]
}

export function FileKindIcon({
  kind,
  open,
  className,
}: {
  kind: FileKind | 'dir'
  open?: boolean
  className?: string
}) {
  const Icon = fileKindIcon(kind, open)
  return <Icon aria-hidden="true" className={className} />
}
