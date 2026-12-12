import { BoardTitle as SharedTitle } from '@dfs/ui/components/board-header'
import { useCopy } from '@dfs/ui/lib/language'
import { LayoutList } from 'lucide-react'
import { headerCopy } from '../copy/board/header'

export function BoardTitle() {
  const copy = useCopy(headerCopy)

  return <SharedTitle icon={<LayoutList />} name={copy.storyboard} />
}
