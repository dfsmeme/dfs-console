import { blockNativeMenu } from '@dfs/ui/lib/use-context-menu'
import { useEffect } from 'react'
import { BoardPage } from './board/page'

export function App() {
  useEffect(blockNativeMenu, [])
  return <BoardPage />
}
