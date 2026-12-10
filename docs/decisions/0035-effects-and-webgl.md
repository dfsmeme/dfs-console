# 0035 特效用 Remotion 官方包加 Three.js，用 WebGL 的镜头单独渲染

- 状态：已替代（被 0049 替代）
- 日期：2026-11-20

## 背景

片子要更好的动画和特效。能用的库很多，但在 Remotion 里必须逐帧可重复（同一帧渲几次都一样），还要能在本机出片。本机出片用 `--gl=egl`，比默认快，但没有 WebGL，显卡也没用上（模板 README 的"渲染和 GPU"）。

## 决定

- 选用：

  | 库 | 用在哪 |
  |---|---|
  | Remotion 官方包：`@remotion/paths`、`shapes`、`noise`、`layout-utils`、`animation-utils`、`rounded-text-box`、`captions`、`motion-blur`、`transitions` | 描线、形状变形、沿路径移动、标题按宽度自适应、圆角字幕框、粒子、转场 |
  | `@remotion/effects` 和着色器转场 | 录屏上的发光、放大镜、局部模糊，漏光，章节转场 |
  | Three.js，经 `@remotion/three`（加 drei，后期处理少用） | 短的 3D 重点镜头 |
  | d3 的 `d3-scale`、`d3-shape` | 图表的计算，SVG 自己画 |

- 不用：GSAP（见下）、Motion（不能按帧驱动）、Theatre.js（停更，编辑器是 AGPL）、Rive、Skia、pixi、anime.js（和上面重复）、自带动画时钟的图表库
- 常用效果做成模板组件库里的组件；各库的写法规矩（只按帧驱动、不用随机和回调）写进 skill `effects`
- 不用 GSAP：`@remotion/gsap` 不支持插件（MorphSVG、SplitText 这些真正多出来的本事用不上），缓动用 theme 的 `EZ`，时间挂在口播的锚点上（绝对帧，用不上时间线的相对编排）；剩下的错峰出现按帧手写（第 i 个从 `at + i × 间隔` 起）就做到。留着它还多一套直接改 DOM 的写法和禁用项，剪辑也不能可视化编辑它（条款，见 `research/vendor-terms.md`）。`@remotion/gsap` 支持插件以后再评估
- 用 WebGL 的镜头（Three.js、`@remotion/effects`、着色器转场）做成单独的合成，出片时用能跑 WebGL 的后端先渲成视频片段，主片用 `<OffthreadVideo>` 放这段，主片照旧用最快的后端。两类各用哪个后端按本机实测定，写进模板的渲染说明
- `remotion` 和所有 `@remotion/*` 包锁同一个精确版本

## 理由

- 大部分要的效果官方包已经有，逐帧天然一致、和 Remotion 同版本发布；第三方只补官方没有的：3D
- WebGL 镜头单独渲染，主片不用为少数镜头整体换慢的后端，分段渲染"同一后端"的规则也不破

## 代价

- 着色器的预览依赖浏览器的 WebGL，个别效果要较新的 Chrome
- 改了 WebGL 镜头要先重渲片段再出片
- 每条片子的依赖变大（three 解包约 21 MB）
