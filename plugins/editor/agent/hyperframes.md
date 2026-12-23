## HyperFrames 工程

当前工程用 HyperFrames，照它的写法改，不换做法：

- 时间由根合成的一条暂停的 GSAP 主时间线管，用工程里装的那份 GSAP，不从网上引；不用 CSS 动画和过渡。别的库挂在主时间线上，按它当前的时刻画一帧
- 镜头是主时间线上的标签 `shot:镜头ID`，打在镜头开始处，到下一个镜头的标签为止；动效是 `motion:动效ID` 和 `motion:动效ID:end` 两个标签
- 声音和视频用 `<audio>`、`<video>` 标签按引擎的写法排，素材相对 `index.html` 引用
- 工程里的 `AGENTS.md`、`CLAUDE.md` 若写着用命令预览、截帧、render、publish，都不照做；只出根合成，分辨率只有和它同比例的 1080p、1440p、4k，放大只能整数倍
