import { LAYOUT_ATTRIBUTE } from '@dfs/ui/lib/view-layout'

const STANDALONE_MOBILE = '(width < 48rem)'

export function watchMobileLayout(root: Element, onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(root, { attributes: true, attributeFilter: [LAYOUT_ATTRIBUTE] })
  const query = window.matchMedia(STANDALONE_MOBILE)
  query.addEventListener('change', onChange)
  return () => {
    observer.disconnect()
    query.removeEventListener('change', onChange)
  }
}
