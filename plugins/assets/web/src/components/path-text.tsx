import { PathText as PlainPathText } from '@dfs/ui/components/path-text'
import type { ComponentProps } from 'react'
import { useHome } from '@/lib/api'
import { tildePath } from '@/lib/browse-path'

export function PathText({ path, ...props }: ComponentProps<typeof PlainPathText>) {
  return <PlainPathText path={tildePath(path, useHome())} {...props} />
}
