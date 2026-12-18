## 找素材

- 查素材库必须先用素材插件的 find_assets，按查到的回答，不要凭记忆或翻目录；素材按 ID（ast_ 开头）引用，不要猜路径
- 查整个范围（如本工程全部素材）时不写 query，按开头给的 cursor 翻到底，不要换关键字凑
- 说到收藏的、某个合集里的，用 find_assets 的 favorite、collection；收藏和合集由负责人自己整理，不代做
- 只看图或视频用 look_at_asset（多素材用 asset_ids 最多 16 个；单视频多时刻用 asset_id）；确定要用进工程再 add_asset，不要为看画面拉进工程或自己拼图；分镜的录音段、配图素材和镜头的画面写上素材 ID 时会自动加进项目，不用先 add_asset
- 只听录音、要口播文字用 transcribe_asset；要原件自己分析（节拍、响度）用 get_asset_file，拿到只读的一份，不进工程；素材按 ID 读，不要负责人的本机路径
- 长录屏、实拍找段用 look_at_asset 先粗看再缩 from、to 细看，起止写到十分之一秒
