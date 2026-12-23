import type { Language } from '@dfs/contracts'
import type { ThirdPartyFile } from '../../../../shared/api'
import { MAIN_BUILD, RELEASE_BUILD, REMOTION_ENGINE } from '../../../../shared/edition.ts'
import { NOTICE_COPY } from './notice.ts'

export interface NoticedComponent {
  id: string
  name: string
  terms: string
  links: { label: string; url: string }[]
}

export interface AboutCopy {
  title: string
  versionPanel: string
  version: string
  edition: Record<ThirdPartyFile['edition'], string>
  editionLabel: string
  privacyPanel: string
  privacy: string
  network: string[]
  noticePanel: string
  licensePanel: string
  license: string
  thirdPartyPanel: string
  noticedIntro: string
  packagesIntro: (count: number, source: ThirdPartyFile['source']) => string
  electronNote: string
  filter: string
  nothingMatches: string
  unknownLicense: string
  loading: string
  loadFailed: string
  retry: string
  noticed: NoticedComponent[]
}

const GSAP_URL = 'https://gsap.com/community/standard-license/'
const FUNASR_LICENSE_URL = 'https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE'
const SENSEVOICE_URL = 'https://github.com/FunAudioLLM/SenseVoice'

export const ABOUT_COPY: Record<Language, AboutCopy> = {
  zh: {
    title: '关于',
    versionPanel: '版本',
    version: '版本',
    edition: { personal: MAIN_BUILD ? '自用版 · 从 main 更新' : '自用版', release: '发布版' },
    editionLabel: '构建',
    privacyPanel: '隐私',
    privacy: `${NOTICE_COPY.zh.points.privacy}联网仅限以下用途：`,
    network: [
      '助手和模型请求：claude、codex、agy、pi 使用本人的账号或 API 密钥直接连接相应服务商。',
      'Codex 登录：通过工作台使用 ChatGPT 登录时，用户在 OpenAI 授权页（auth.openai.com）完成授权。工作台通过该站点换取和刷新令牌，退出登录时撤销令牌。Codex 使用令牌访问 api.openai.com。本机登录由 Codex 自行管理。',
      RELEASE_BUILD
        ? '检查更新：Claude（downloads.claude.ai）、Codex（releases.openai.com）和 npm 包（registry.npmjs.org）。桌面程序还从 github.com 上的 dfsmeme/dfs-console 发布页读取已签名的版本清单，自动更新时从同一页面下载安装包。'
        : '检查更新：Claude（downloads.claude.ai）、Codex（releases.openai.com）和 npm 包（registry.npmjs.org）。',
      REMOTION_ENGINE
        ? '下载引擎：已有的 HyperFrames、Remotion 项目安装依赖和出片时，通过 npx 和 npm 从 registry.npmjs.org 下载 HyperFrames、Remotion 和 GSAP。渲染所需的 Chrome Headless Shell 由 HyperFrames 从 Google 的 storage.googleapis.com 下载，或由 Remotion 从 remotion.media 下载。'
        : '下载引擎：已有的 HyperFrames 项目安装依赖和出片时，通过 npx 和 npm 从 registry.npmjs.org 下载 HyperFrames 和 GSAP。HyperFrames 从 Google 的 storage.googleapis.com 下载渲染所需的 Chrome Headless Shell。',
      '下载模型：首次转写时，从 GitHub 上的 sherpa-onnx 发布页（github.com/k2-fsa/sherpa-onnx）下载 SenseVoice-Small 和 silero VAD。',
      '选题：启用信息源后，每天读取一次所启用的 RSS 或 Atom 地址，默认都不启用。实测时，本机的独立浏览器或桌面软件会访问所测的网页或服务。',
      '生成缺的画面：在设置中选择视频平台并填写 API key 后，每次在分镜表上确认才向所选平台 fal 或 HeyGen 提交提示词、照片和录音，并查询、下载结果。默认不选平台。',
    ],
    noticePanel: NOTICE_COPY.zh.title,
    licensePanel: '许可',
    license: '工作台按 MIT 许可开源，全文如下。随程序分发的第三方包适用各自的许可，不在工作台的 MIT 许可范围内。',
    thirdPartyPanel: '第三方许可',
    noticedIntro: '以下组件适用各自的许可条款：',
    packagesIntro: (count: string | number | null | undefined, source: string | number | null | undefined) =>
      source === 'installed'
        ? `随程序分发的包（${count} 个）按打包时实际安装的依赖列出。`
        : `工作台和插件的运行时依赖（${count} 个包），列表在构建时生成。`,
    electronNote: 'Electron 随附的 Chromium 等组件的许可见安装目录下的 LICENSES.chromium.html。',
    filter: '按名称或许可筛选',
    nothingMatches: '没有匹配的包',
    unknownLicense: '未写明',
    loading: '正在读取…',
    loadFailed: '第三方列表读取失败',
    retry: '重试',
    noticed: [
      {
        id: 'gsap',
        name: 'GSAP',
        terms:
          '风格插件使用 GSAP 预览效果。GSAP 随程序原样分发，保留版权声明。视频项目单独从 npm 安装 GSAP。GSAP 适用 Webflow 的 GSAP 标准许可，不在工作台的 MIT 许可范围内，也不通过 MIT 许可再授权。可免费使用，包括商用。不得移除版权声明，不得用于与 Webflow 竞争的无代码可视化动画制作工具。',
        links: [{ label: 'GSAP 标准许可', url: GSAP_URL }],
      },
      {
        id: 'sensevoice',
        name: 'SenseVoice-Small',
        terms:
          '口播转写使用阿里 FunAudioLLM 的 SenseVoice-Small 语音识别模型。该模型不随程序分发，工作台在首次转写时从 sherpa-onnx 发布页下载到本机。根据 FunASR 模型开源协议 1.1，使用时须注明出处和作者，并保留模型名称。协议规定，模型仅供参考和学习，作者不承担责任。',
        links: [
          { label: 'FunASR 模型开源协议', url: FUNASR_LICENSE_URL },
          { label: 'SenseVoice', url: SENSEVOICE_URL },
        ],
      },
      ...(REMOTION_ENGINE
        ? [
            {
              id: 'remotion',
              name: 'Remotion',
              terms:
                '自用版包含 Remotion，适用 Remotion 自身的许可，不在 MIT 许可范围内。个人和 3 人以内的公司可免费使用。超过 3 人的公司使用 Remotion 出片时，须自行购买 Remotion 的公司许可。',
              links: [{ label: 'Remotion 许可', url: 'https://www.remotion.dev/license' }],
            },
          ]
        : []),
    ],
  },
  en: {
    title: 'About',
    versionPanel: 'Version',
    version: 'Version',
    edition: {
      personal: MAIN_BUILD ? 'Personal build · Update from main' : 'Personal build',
      release: 'Release build',
    },
    editionLabel: 'Build',
    privacyPanel: 'Privacy',
    privacy: `${NOTICE_COPY.en.points.privacy} Network access is limited to the following purposes:`,
    network: [
      'Agent and model requests: claude, codex, agy and pi connect directly to the relevant provider using your own account or API key.',
      'Codex sign-in: When you sign in with ChatGPT through DFS Console, you authorize access at auth.openai.com. DFS Console obtains and refreshes tokens there and revokes them on sign-out. Codex uses the token to access api.openai.com. Codex manages local sign-in independently.',
      RELEASE_BUILD
        ? 'Update checks: Claude (downloads.claude.ai), Codex (releases.openai.com) and npm packages (registry.npmjs.org). The desktop app also reads the signed update manifest from the dfsmeme/dfs-console releases page on github.com and downloads automatic updates from the same page.'
        : 'Update checks: Claude (downloads.claude.ai), Codex (releases.openai.com) and npm packages (registry.npmjs.org).',
      REMOTION_ENGINE
        ? 'Engine downloads: When installing dependencies or rendering in existing HyperFrames and Remotion projects, DFS Console uses npx and npm to download HyperFrames, Remotion and GSAP from registry.npmjs.org. For rendering, HyperFrames downloads Chrome Headless Shell from Google (storage.googleapis.com) and Remotion downloads it from remotion.media.'
        : 'Engine downloads: When installing dependencies or rendering in existing HyperFrames projects, DFS Console uses npx and npm to download HyperFrames and GSAP from registry.npmjs.org. HyperFrames downloads Chrome Headless Shell from Google (storage.googleapis.com) for rendering.',
      'Model downloads: For the first transcription, DFS Console downloads SenseVoice-Small and silero VAD from the sherpa-onnx releases page on GitHub (github.com/k2-fsa/sherpa-onnx).',
      'Topics: Once you enable a source, DFS Console reads its RSS or Atom address once a day. All sources are off by default. During tests, an isolated browser or desktop app on this computer connects to the page or service being tested.',
      'Generated visuals: After you choose a video platform and enter its API key in Settings, each request is sent only when you approve it on the storyboard. DFS Console then sends the prompt, photo and recording to fal or HeyGen, whichever you chose, and checks for and downloads the result. No platform is selected by default.',
    ],
    noticePanel: NOTICE_COPY.en.title,
    licensePanel: 'License',
    license:
      'DFS Console is open source under the MIT License, shown in full below. Bundled third-party packages keep their own licenses and are not covered by MIT.',
    thirdPartyPanel: 'Third-party licenses',
    noticedIntro: 'The following components have separate license terms:',
    packagesIntro: (count, source) =>
      source === 'installed'
        ? `Bundled packages (${count}) · This list is based on the dependencies installed during packaging.`
        : `Runtime packages (${count}) · This list is generated at build time from the dependencies of DFS Console and its plugins.`,
    electronNote:
      'Licenses for Chromium and other components bundled with Electron are in LICENSES.chromium.html in the install folder.',
    filter: 'Filter by name or license',
    nothingMatches: 'No matching packages',
    unknownLicense: 'Not stated',
    loading: 'Loading…',
    loadFailed: 'Could not load the third-party list',
    retry: 'Retry',
    noticed: [
      {
        id: 'gsap',
        name: 'GSAP',
        terms:
          'The styles plugin bundles an unmodified copy of GSAP for effect previews, with copyright notices intact. Video projects install GSAP separately from npm. The Webflow GSAP Standard License permits free use, including commercial use. The MIT License for DFS Console does not cover or sublicense GSAP. Do not remove copyright notices or use GSAP in no-code visual animation tools that compete with Webflow.',
        links: [{ label: 'GSAP Standard License', url: GSAP_URL }],
      },
      {
        id: 'sensevoice',
        name: 'SenseVoice-Small',
        terms:
          'Transcription uses the SenseVoice-Small speech recognition model by Alibaba FunAudioLLM. DFS Console downloads the model to your computer from the sherpa-onnx releases page on first use. It is not bundled with the app. Under the FunASR Model License 1.1, you must credit the source and authors and retain the model name. The license states that the model is for reference and learning only and the authors accept no liability.',
        links: [
          { label: 'FunASR Model License', url: FUNASR_LICENSE_URL },
          { label: 'SenseVoice', url: SENSEVOICE_URL },
        ],
      },
      ...(REMOTION_ENGINE
        ? [
            {
              id: 'remotion',
              name: 'Remotion',
              terms:
                'The personal build includes Remotion under its own license, separate from the MIT License. Individuals and companies with up to 3 people may use it for free. Companies with more than 3 people must purchase their own Remotion company license to render videos with Remotion.',
              links: [{ label: 'Remotion license', url: 'https://www.remotion.dev/license' }],
            },
          ]
        : []),
    ],
  },
}
