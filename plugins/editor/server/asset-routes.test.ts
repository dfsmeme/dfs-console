import { expect, it, vi } from 'vitest'
import { assetRoutes, type ProjectAssetsApi } from './asset-routes.ts'

const ID = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'

it('移出项目只收 references/ 里的路径，引擎目录里的不转给清单', async () => {
  const remove = vi.fn(async ({ path }: { path: string }) => ({ ok: true as const, path, file: 'deleted' as const }))
  const app = assetRoutes(() => ({ remove }) as unknown as ProjectAssetsApi)
  const ask = async (path: string) => {
    const res = await app.request('/project-assets/remove', {
      method: 'POST',
      body: JSON.stringify({ assetId: ID, path }),
    })
    return res.json()
  }
  expect(await ask('video/assets/r01.mov')).toMatchObject({ ok: false })
  expect(await ask('references/../video/r01.mov')).toMatchObject({ ok: false })
  expect(remove).not.toHaveBeenCalled()
  expect(await ask('references/r01.mov')).toEqual({ ok: true, path: 'references/r01.mov', file: 'deleted' })
})
