import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { commonCopy } from './copy/common'
import { go, type View } from './lib/view-state'
import { Bar } from './parts'

export function TopicBar({ view, name, children }: { view: View; name: string | null; children?: ReactNode }) {
  const copy = useCopy(commonCopy)
  return (
    <Bar
      view={view}
      title={
        <>
          <Button variant="ghost" size="sm" onClick={() => go({ ...view, topic: null })} data-testid="all-topics">
            <ChevronLeft />
            {copy.allTopics}
          </Button>
          {name ? <span className="min-w-0 max-w-64 truncate font-medium text-sm">{name}</span> : null}
        </>
      }
    >
      {children}
    </Bar>
  )
}
