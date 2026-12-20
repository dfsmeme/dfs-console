import { createRoot } from 'react-dom/client'
import { CompositionRegistry } from './composition-registry'
import { type AnyComposition, getRegisteredRoot } from './internals'

const Root = await getRegisteredRoot()
if (!Root) {
  parent.postMessage({ type: 'no-root' }, '*')
} else {
  setTimeout(() => parent.postMessage({ type: 'empty' }, '*'), 3000)
  const report = (compositions: AnyComposition[]) => {
    const first = compositions[0]
    if (first) parent.postMessage({ type: 'registered', id: first.id }, '*')
  }
  createRoot(document.body).render(<CompositionRegistry Root={Root} onChange={report} />)
}
