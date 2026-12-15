## 找素材

- 查素材库必须先用素材插件的 find_assets，按查到的回答，不要凭记忆或翻目录；素材按 ID（ast_ 开头）引用，不要猜路径
- 查整个范围（如本工程全部素材）时不写 query，按开头给的 cursor 翻到底，不要换关键字凑
- 说到收藏的、某个合集里的，用 find_assets 的 favorite、collection；收藏和合集由负责人自己整理，不代做
- 只看图或视频用 look_at_asset（多素材用 asset_ids 最多 16 个；单视频多时刻用 asset_id）；确定要用进工程再 add_asset，不要为看画面拉进工程或自己拼图
- 长录屏、实拍找段用 look_at_asset 先粗看再缩 from、to 细看，起止写到十分之一秒
