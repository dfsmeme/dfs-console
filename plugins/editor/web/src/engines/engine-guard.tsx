import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { FolderX, Scissors } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { AreaEmpty } from '@/components/area-empty'
import { PageShell } from '@/components/page-shell'
import { useEnginesState } from '@/lib/api'
import { engineGuardCopy } from '../copy/engines/engine-guard'
import { currentEngine, entryUrl } from './engines'

export function EngineGuard({ children }: { children: ReactNode }) {
  const copy = useCopy(engineGuardCopy)

  const state = useEnginesState()
  const current = currentEngine(state, window.location.pathname)
  const [seen, setSeen] = useState<string | null>(null)
  useEffect(() => {
    if (current && state) setSeen((old) => old ?? state.revision)
  }, [current, state])
  if (!seen || !state || (current && seen === state.revision)) return children
  return (
    <div className="fixed inset-0 z-50 bg-background" data-testid="engine-gone">
      <PageShell icon={Scissors} view={copy.editor}>
        <AreaEmpty icon={<FolderX />} status title={copy.changed} description={state.problem ?? copy.changedBody}>
          <Button size="lg" onClick={() => window.location.assign(entryUrl(state, window.location.search))}>
            {copy.reopen}
          </Button>
        </AreaEmpty>
      </PageShell>
    </div>
  )
}
