## Remotion 工程

当前工程用 Remotion，照它的写法改，不换做法：

- 每一帧照当前帧算（`useCurrentFrame`、`interpolate`、`spring` 这类），不用 CSS 动画和过渡、`requestAnimationFrame`、定时器；随机数用 `random(种子)`，别的库按当前帧画
- 镜头和动效的标记是只占时间、里面不放东西的 `Sequence`，`name` 写 `shot:镜头ID` 或 `motion:动效ID`，起止就是它的起止；镜头首尾相接，动效可以重叠
- 素材放在 `public/`，用 `staticFile()` 读
- 工程里有几个合成时，`grab_frames`、`check_video`、`render` 的 `composition` 写合成 id；帧率在合成里改，出片时不能改
