import { lazy, Suspense } from 'react'
import { appUrl } from '@/lib/app-url'
import { EngineGuard } from './engine-guard'
import { isUiBase } from './engines'

const loadRemotion = () => import('../App').then(({ App }) => ({ default: App }))
const loadHyperframes = () =>
  import('../hyperframes/hyperframes-app').then(({ HyperframesApp }) => ({ default: HyperframesApp }))

const ui = import.meta.env.PROD ? import.meta.env.MODE !== 'remotion' : isUiBase(appUrl(''))
const Page = lazy(ui ? loadHyperframes : loadRemotion)

export function Entry() {
  return (
    <EngineGuard>
      <Suspense fallback={<div className="h-view bg-background" />}>
        <Page />
      </Suspense>
    </EngineGuard>
  )
}
