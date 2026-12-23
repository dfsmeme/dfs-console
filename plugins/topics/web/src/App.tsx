import { onViewParams, postViewParams } from '@dfs/ui/lib/host'
import { blockNativeMenu } from '@dfs/ui/lib/use-context-menu'
import { useEffect } from 'react'
import { go, readView, useView, viewFromHost, viewParams } from './lib/view-state'
import { LeadsPage } from './pages/leads'
import { ResearchPage } from './pages/research'
import { TopicPage } from './pages/topic'
import { TopicList } from './pages/topic-list'

export function App() {
  const view = useView()
  const { section, topic } = view
  useEffect(blockNativeMenu, [])
  useEffect(() => postViewParams(viewParams({ section, topic })), [section, topic])
  useEffect(() => onViewParams((params) => go(viewFromHost(params, readView(window.location.search)))), [])
  return (
    <div className="flex h-svh flex-col overflow-hidden bg-background text-foreground">
      {section === 'leads' ? (
        <LeadsPage view={view} />
      ) : topic === null ? (
        <TopicList view={view} />
      ) : section === 'topics' ? (
        <TopicPage key={topic} view={view} project={topic} />
      ) : (
        <ResearchPage key={topic} view={view} project={topic} />
      )}
    </div>
  )
}
