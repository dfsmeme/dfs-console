import { bilingual } from '@dfs/contracts'

export const climbCaptureCopy = bilingual({
  zh: {
    notRun: '量化检查未执行',
    failed: (error: string | number | null | undefined) => `量化检查失败：${error}`,
    prepare: '准备',
    noProject: '项目里没有 Remotion 或 HyperFrames 工程',
    checking: (engine: string | number | null | undefined, dir: string | number | null | undefined) =>
      `量化检查：${engine} 工程 ${dir}`,
    progress: (progress: string | number | null | undefined) => `量化检查：${progress}`,
    noSegments: '未获取镜头分段，未截帧',
    nothingToGrab: '范围里没有能截帧的段',
    grabbing: (plannedCount: string | number | null | undefined) => `截帧：${plannedCount} 张`,
  },
  en: {
    notRun: "Measured checks didn't run",
    failed: (error: string | number | null | undefined) => `Measured checks failed: ${error}`,
    prepare: 'Preparing',
    noProject: 'The project has no Remotion or HyperFrames project',
    checking: (engine: string | number | null | undefined, dir: string | number | null | undefined) =>
      `Measured checks: ${engine} project ${dir}`,
    progress: (progress: string | number | null | undefined) => `Measured checks: ${progress}`,
    noSegments: "Couldn't get shot segments, so no frames were grabbed",
    nothingToGrab: 'Nothing in scope to grab frames from',
    grabbing: (plannedCount: string | number | null | undefined) => `Grabbing frames: ${plannedCount}`,
  },
})
