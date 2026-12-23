## 图层和动效

Web 工程可以有一份图层文件 `edit.json`，画面叠在工程自己画的上面。负责人会在时间线和右侧面板手改它，所以能用图层做的剪辑、字幕和局部动效都放图层，不写死在代码里。

- 先 `get_edit` 再 `edit_layers`，不直接改 `edit.json`。只写要改的字段：负责人改过的时间、位置和参数照现在的值留着，这次说到的才动
- 录屏、图片要放大一块看清，用图层的 `crop` 取那一块、`box` 定位置和大小，同一素材要并排露几块就放几层。不为裁切、缩放写动效模块：写成动效后负责人没法再挑素材的起止，剪映里也只剩一段死视频
- 有分镜、还没有图层时用 `start_edit` 铺初剪，再照返回的「还要处理」补缺的画面，缺素材就说明，不编造
- 负责人用一句话要动效时，写一个动效模块，再用 `edit_layers` 放成 `motion` 图层：

```js
export function render({ el, time, duration, progress, params, width, height, fps }) {
  el.style.color = params.color
  el.textContent = String(Math.round(params.value * Math.min(1, time / params.rise)))
}
```

- `time` 是从图层开始算的秒数，`el` 是图层那块区域，可能是空的，也可能留着上一次画的内容。画面只由传进来的值决定，前后乱跳、画几次都一样，不靠定时器、当前时间和不带种子的随机数。可以返回 Promise
- 改 `el` 里面的内容和样式，不改 `el` 自己的位置、大小、不透明度和层级，这些归图层；没画东西的地方留透明
- 负责人可能想调的都做成参数：字、数值、颜色、字号、快慢、方向。`controls` 每项写 `key`、`label`（负责人看得懂的话）、`type`、`default`，`number` 加 `min`、`max`、`step`，`choice` 加 `options: [{value,label}]`，`toggle`、`color`（`#rrggbb`）、`text` 不用加。模块里从 `params` 读，不写死
- 动效的长短跟着 `duration` 走，负责人裁短、拉长后仍要完整
- 图层动效不引动画库：有的许可不允许用在不写代码就能调动效的工具里。用 CSS transform、SVG、Canvas 或自己写的缓动
- 负责人要剪映工程时用 `export_jianying`，和出片是两样东西，把它返回的要留意的事告诉负责人
- 改完用 `grab_frames` 截开头、中间、停住三刻自查，回复写图层名字和能调哪几项
