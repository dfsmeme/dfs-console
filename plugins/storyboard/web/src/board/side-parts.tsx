import { useVersions as useSharedVersions } from '@dfs/ui/components/side-parts'
import { fetchVersions } from '@/lib/api'

export function useVersions(id: string, version: number, count: number) {
  return useSharedVersions(fetchVersions, id, version, count)
}
