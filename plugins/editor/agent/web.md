## Web 工程

当前工程是一个网页，怎么做由你按画面需要决定：DOM、SVG、Canvas、WebGL、着色器、逐帧绘制、任何库或自写代码都行。工作台只认下面的约定：

- `index.html` 是唯一入口，写 `<meta name="dfs-video" content="width=1080, height=1920, fps=30, duration=12">`，尺寸、帧率、片长以它为准
- 页面设好 `window.dfsVideo`：
  - `seek(seconds)`：把整个画面摆成这一刻的样子，可以返回 Promise。预览、截帧、出片都靠它，会前后乱跳，也会分给几个页面同时画
  - `ready`（选填）：字体、模型、数据载入完的 Promise
  - `media`（选填）：成片里的声音，`[{ src, start, duration, from, volume }]`，按秒，`from` 是从素材第几秒起。声音只从这里来，`<video>` 自带的声音也要列；淡入淡出、闪避和合成音效先用 ffmpeg 做成文件。声音放进图层时不在这里重复列
  - `marks`（选填）：`{ 名字: 秒 }`。镜头写 `shot:镜头ID`，按顺序首尾相接；动效写 `motion:动效ID` 和 `motion:动效ID:end`
- 画面只由 `seconds` 决定，同一刻画几次都一样：不靠 `requestAnimationFrame`、定时器、当前时间、自己播放的动画或不带种子的随机数。CSS 和 Web Animations 动画先暂停，在 `seek` 里设 `currentTime`；`<video>` 也在 `seek` 里设 `currentTime`，工作台会等它解码好
- 库、字体和素材都放在工程里，用相对路径读；页面联不了网，也没有 `localStorage`。脚本用 `type="module"`，报错才带行号
- 需要构建时自己跑，把产物也放进工程：工作台只打开 `index.html`，不执行工程里的命令
- 画布按 `devicePixelRatio` 放大；画在画布里的字，`check_video` 的排版项量不到，要截帧看
