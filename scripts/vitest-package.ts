import { availableParallelism } from 'node:os'

export const maxWorkers = Math.max(1, Math.min(4, availableParallelism() - 1))

export default {
  test: { maxWorkers, globalSetup: ['../../scripts/test-tmpdir.ts'] },
}
