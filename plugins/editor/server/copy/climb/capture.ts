import { bilingual } from '@dfs/contracts'

export const climbCaptureCopy = bilingual({
  zh: {
    notRun: '量化检查没跑',
    failed: (error: string | number | null | undefined) => `量化检查没跑成：${error}`,
    prepare: '准备',
    noProject: '项目里没有 Remotion 或 HyperFrames 工程',
    checking: (engine: string | number | null | undefined, dir: string | number | null | undefined) =>
      `量化检查：${engine} 工程 ${dir}`,
    progress: (progress: string | number | null | undefined) => `量化检查：${progress}`,
    noSegments: '没拿到镜头的分段，没截帧',
    nothingToGrab: '范围里没有能截帧的段',
    grabbing: (plannedCount: string | number | null | undefined) => `截帧：${plannedCount} 张`,
  },
  en: {
    notRun: "Metric checks didn't run",
    failed: (error: string | number | null | undefined) => `Metric checks failed: ${error}`,
    prepare: 'Preparing',
    noProject: 'The project has no Remotion or HyperFrames project',
    checking: (engine: string | number | null | undefined, dir: string | number | null | undefined) =>
      `Metric checks: ${engine} project ${dir}`,
    progress: (progress: string | number | null | undefined) => `Metric checks: ${progress}`,
    noSegments: "Couldn't get shot segments, so no frames were grabbed",
    nothingToGrab: 'Nothing in scope to grab frames from',
    grabbing: (plannedCount: string | number | null | undefined) => `Grabbing frames: ${plannedCount}`,
  },
})
