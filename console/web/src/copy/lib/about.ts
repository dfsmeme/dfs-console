import type { Language } from '@dfs/contracts'
import type { ThirdPartyFile } from '../../../../shared/api'
import { MAIN_BUILD, RELEASE_BUILD, REMOTION_ENGINE } from '../../../../shared/edition.ts'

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
  noticeAgain: string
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
    privacy: '工作台什么都不收集，也不上报：没有遥测，没有崩溃上报。只为下面几件事联网：',
    network: [
      '助手和模型的请求：claude、codex、agy、pi 用你自己的账号和 key 直接连各家',
      'Codex 用 ChatGPT 登录：在 OpenAI 的授权页（auth.openai.com）授权，工作台向 auth.openai.com 换令牌、续期、退出时撤销；Codex 拿令牌连 api.openai.com',
      RELEASE_BUILD
        ? '查新版本：Claude（downloads.claude.ai）、Codex（releases.openai.com）、npm 上的包（registry.npmjs.org）；桌面程序从 github.com 上 dfsmeme/dfs-console 的发布页读签名的版本清单查自己的新版本，自动更新时也从那里下载安装包'
        : '查新版本：Claude（downloads.claude.ai）、Codex（releases.openai.com）、npm 上的包（registry.npmjs.org）',
      REMOTION_ENGINE
        ? '下载引擎：新建和出片时用 npx、npm 从 npm（registry.npmjs.org）下载 HyperFrames、Remotion 和 GSAP；渲染用的 Chrome Headless Shell 由引擎自己下载（HyperFrames 从 Google 的 storage.googleapis.com，Remotion 从 remotion.media）'
        : '下载引擎：新建和出片时用 npx、npm 从 npm（registry.npmjs.org）下载 HyperFrames 和 GSAP；渲染用的 Chrome Headless Shell 由 HyperFrames 从 Google 的 storage.googleapis.com 下载',
      '下载模型：第一次转写时从 GitHub 上 sherpa-onnx 的发布页（github.com/k2-fsa/sherpa-onnx）下载 SenseVoice-Small 和 silero VAD',
    ],
    noticePanel: '使用须知',
    noticeAgain: '再看一遍',
    licensePanel: '许可',
    license: '工作台按 MIT 许可开源，全文如下。随程序带的第三方包各按自己的许可，不在 MIT 之内。',
    thirdPartyPanel: '第三方许可',
    noticedIntro: '这几样有自己的条件，单独写明：',
    packagesIntro: (count: string | number | null | undefined, source: string | number | null | undefined) =>
      source === 'installed'
        ? `随程序带的 ${count} 个包，打包时从装进包里的依赖生成：`
        : `工作台和插件运行时用到的 ${count} 个包，构建时从依赖生成：`,
    electronNote: 'Electron 自带的 Chromium 等组件的许可见安装目录里的 LICENSES.chromium.html。',
    filter: '按名字或许可筛选',
    nothingMatches: '没有对得上的包',
    unknownLicense: '未写明',
    loading: '正在读取…',
    loadFailed: '第三方列表读取失败',
    retry: '重试',
    noticed: [
      {
        id: 'gsap',
        name: 'GSAP',
        terms:
          '风格插件的效果预览随程序带着 GSAP（原样带，保留它的版权声明），视频项目里的 GSAP 由项目自己从 npm 装。按 Webflow 的 GSAP 标准许可使用，不算进工作台的 MIT，也不随 MIT 再授权：可以免费用、可以商用；不得去掉它的版权声明；不得用在不写代码就能做动画、和 Webflow 竞争的可视化工具里。',
        links: [{ label: 'GSAP 标准许可', url: GSAP_URL }],
      },
      {
        id: 'sensevoice',
        name: 'SenseVoice-Small',
        terms:
          '口播转写用的识别模型，出自阿里 FunAudioLLM 的 SenseVoice-Small。不随程序带：第一次转写时由工作台在你的电脑上从 sherpa-onnx 的发布页下载。按 FunASR 模型开源协议 1.1 使用：要写明出处和作者、保留模型名；协议写明模型只供参考和学习、作者不担责。',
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
                '这个版本（自用版）带 Remotion，按 Remotion 自己的许可使用，不在 MIT 之内：个人和 3 人以内的公司免费；用 Remotion 出片的公司超过 3 人，要自己买 Remotion 的公司许可。',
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
    privacy: 'The console collects and reports nothing: no telemetry, no crash reports. It goes online only for these:',
    network: [
      'Agent and model requests: claude, codex, agy and pi connect to each provider directly with your own accounts and keys',
      'Codex sign-in with ChatGPT: you authorize on the OpenAI page (auth.openai.com); the console exchanges, renews and, on sign-out, revokes tokens with auth.openai.com, and Codex uses the token with api.openai.com',
      RELEASE_BUILD
        ? 'Checking for new versions: Claude (downloads.claude.ai), Codex (releases.openai.com), packages on npm (registry.npmjs.org); the desktop app reads a signed update manifest from the dfsmeme/dfs-console releases on github.com and downloads updates from there'
        : 'Checking for new versions: Claude (downloads.claude.ai), Codex (releases.openai.com), packages on npm (registry.npmjs.org)',
      REMOTION_ENGINE
        ? 'Downloading engines: creating projects and rendering use npx and npm to download HyperFrames, Remotion and GSAP from npm (registry.npmjs.org); each engine downloads the Chrome Headless Shell it renders with (HyperFrames from Google at storage.googleapis.com, Remotion from remotion.media)'
        : 'Downloading engines: creating projects and rendering use npx and npm to download HyperFrames and GSAP from npm (registry.npmjs.org); HyperFrames downloads the Chrome Headless Shell it renders with from Google at storage.googleapis.com',
      'Downloading models: the first transcription downloads SenseVoice-Small and silero VAD from the sherpa-onnx releases on GitHub (github.com/k2-fsa/sherpa-onnx)',
    ],
    noticePanel: 'Before you start',
    noticeAgain: 'Read again',
    licensePanel: 'License',
    license:
      'DFS Console is open source under the MIT License, shown in full below. Bundled third-party packages keep their own licenses and are not covered by MIT.',
    thirdPartyPanel: 'Third-party licenses',
    noticedIntro: 'These come with their own conditions:',
    packagesIntro: (count, source) =>
      source === 'installed'
        ? `${count} packages bundled with the app, generated from the dependencies packed into it:`
        : `${count} packages the console and plugins use at runtime, generated from the dependencies at build time:`,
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
          "The styles plugin ships GSAP unmodified, with its copyright notices, for its effect previews; video projects install their own GSAP from npm. Used under the Webflow GSAP Standard License, which is not covered by or sublicensed under the console's MIT License: free, including commercial use; do not remove its copyright notices; do not use it in no-code visual animation tools that compete with Webflow.",
        links: [{ label: 'GSAP Standard License', url: GSAP_URL }],
      },
      {
        id: 'sensevoice',
        name: 'SenseVoice-Small',
        terms:
          'The speech recognition model for transcripts is SenseVoice-Small by Alibaba FunAudioLLM. It is not bundled: the console downloads it on your computer from the sherpa-onnx releases the first time you transcribe. Used under the FunASR Model License 1.1: credit the source and authors and keep the model name; the license says the model is for reference and learning and the authors accept no liability.',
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
                'This (personal) build includes Remotion under its own license, not MIT: free for individuals and companies of up to 3 people; a company of more than 3 people that renders videos with Remotion needs its own Remotion company license.',
              links: [{ label: 'Remotion license', url: 'https://www.remotion.dev/license' }],
            },
          ]
        : []),
    ],
  },
}
