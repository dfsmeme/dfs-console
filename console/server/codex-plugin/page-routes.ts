import { PAGE_PLUGINS, type PagePlugin } from '../../shared/codex-panel.ts'

export const PAGE_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

const ROUTES: Record<PagePlugin, string> = {
  assets: `
    GET health work assets asset-places destinations folder-assets imports/current project-options project-uses refs
    GET remote-assets settings storage unused-count upload-batches upload-batches/:/items uploads/:
    GET assets/: assets/:/card assets/:/file assets/:/frame assets/:/preview assets/:/thumbnail assets/:/waveform
    GET assets/:/words remote-assets/:/:/thumb remote-assets/:/:/preview-file
    POST assets/associate assets/briefs assets/delete-plan assets/existing assets/favorite assets/uses
    POST assets/:/add-to-project assets/:/remove-from-project assets/:/retry assets/:/visual
    POST collections collections/assign remote-assets/:/:/preview
    POST upload-batches upload-batches/clear upload-batches/:/items upload-batches/:/claim upload-batches/:/pause
    POST upload-batches/:/resume upload-batches/:/cancel upload-batches/:/retry
    POST uploads/:/pause uploads/:/resume uploads/:/retry uploads/:/restart uploads/:/precheck
    PATCH assets/: collections/: uploads/:
    DELETE collections/: upload-batches/:/items/:`,
  styles: `
    GET health work stages project-style library library/uses collections proposals proposals/:/file
    GET styles styles/: styles/:/cover styles/:/shown-cover styles/:/materials styles/:/materials/* styles/:/originals
    GET styles/:/originals/* styles/:/versions styles/:/versions/: styles/:/versions/:/cover
    GET styles/:/versions/:/materials styles/:/versions/:/materials/* styles/:/versions/:/originals
    GET styles/:/versions/:/originals/* styles/:/compare styles/:/curation styles/:/examples/:
    GET styles/:/examples/:/thumb drafts/: drafts/:/cover drafts/:/files/: drafts/:/files/:/* drafts/:/thread
    GET effects effects/: effects/:/versions effects/:/versions/: effects/:/cover effects/:/demo
    GET effects/:/originals/* effects/:/files/* effect-drafts/: effect-drafts/:/thread
    POST project-style library/favorite collections collections/assign styles styles/:/copy styles/:/restore
    POST styles/:/package styles/:/examples styles/:/curation/:/revert imports imports/: effects/:/restore
    POST effect-drafts effect-drafts/:/originals proposals/:/reject
    PUT styles/: styles/:/cover effects/:
    PATCH collections/:
    DELETE collections/: styles/:/cover styles/:/examples/: drafts/: effect-drafts/: imports/:`,
  topics: `
    GET health work leads topics topics/: topics/:/jobs folders library library/:/thumbnail
    POST leads/collect leads/screen leads/:/confirm leads/:/skip leads/:/restore sources sources/enable
    POST topics/: topics/:/outlines topics/:/select topics/:/supplements
    PATCH topics/: topics/:/materials/:
    DELETE sources/:`,
  storyboard: `
    GET health work storyboard shots shots/:/thumb climbs climbs/: visuals main-style versions/: files styles
    GET styles/:/cover effects effects/:/cover library library/:/thumbnail library/:/media library/:/frame
    GET media/asset/: media/file media/missing
    POST storyboard/ops storyboard/undo storyboard/revert storyboard/seen storyboard/refresh styles main-style
    POST climbs/:/adopt climbs/:/reject climbs/:/restore`,
  shotlist: `
    GET health work shotlist versions/: frames/: frames/:/thumb files effects effects/:/cover library
    GET library/:/thumbnail library/:/media library/:/frame media/asset/: media/file media/missing
    POST shotlist/ops shotlist/undo shotlist/revert shotlist/seen shotlist/refresh snapshots`,
}

function compiled(text: string) {
  const routes = new Map<string, RegExp[]>()
  for (const line of text.trim().split('\n')) {
    const [method = '', ...paths] = line.trim().split(/\s+/)
    const known = routes.get(method) ?? []
    for (const path of paths)
      known.push(new RegExp(`^api/${path.replaceAll('*', '.+').replaceAll(':', '[^/]+').replaceAll('/', '\\/')}$`))
    routes.set(method, known)
  }
  return routes
}

const ALLOWED = Object.fromEntries(PAGE_PLUGINS.map((id) => [id, compiled(ROUTES[id])])) as Record<
  PagePlugin,
  Map<string, RegExp[]>
>

const TRICK = /[\\\s#]|%(?:2e|2f|5c|00)/i

export function plainPath(path: string) {
  const [pathname = ''] = path.split('?', 1)
  if (TRICK.test(path) || pathname.startsWith('/')) return null
  return pathname.split('/').some((part) => part === '' || part === '.' || part === '..') ? null : pathname
}

export function pageMayCall(plugin: PagePlugin, method: string, path: string) {
  const pathname = plainPath(path)
  return pathname !== null && (ALLOWED[plugin].get(method)?.some((route) => route.test(pathname)) ?? false)
}
