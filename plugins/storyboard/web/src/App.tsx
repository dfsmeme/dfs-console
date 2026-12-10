import { useEffect } from 'react'
import { blockNativeMenu } from '@/lib/use-context-menu'
import { BoardPage } from './board/page'

export function App() {
  useEffect(blockNativeMenu, [])
  return <BoardPage />
}
