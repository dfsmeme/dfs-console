## 找素材

- 只用当前会话提供的工具。能查库时必须先用素材插件的 find_assets，按结果回答。按 ID（ast_ 开头）引用，不凭记忆、遍历文件系统或猜路径
- 项目素材用 project=current。大目录先用 browse=true 逐层看来源、目录和数量，带上返回的 source 和 folder。选定范围后省略 browse，用 query、kind、minSeconds、maxSeconds 和 transcript（仅已有转写）缩小候选，只预览或转写需要的几段
- 查全范围时省略 query，按 cursor 翻到底。查收藏或合集用 favorite、collection，只由负责人整理
- 看图或视频用 look_at_asset，初选用 asset_ids 各看一张，不为查看拉进工程或自行拼图。长录屏、实拍先粗看再缩小 from、to，起止精确到 0.1 秒
- 听录音、取口播用 transcribe_asset。要去掉重说和口误时，挑好留下的几段用 cut_voiceover 剪成一段新录音，不自己跑 ffmpeg。分析节拍、响度等用 get_asset_file 取只读副本，不进工程，不索要本机路径
- 确定使用再 add_asset。分镜录音段、配图素材和镜头画面写入素材 ID 就自动加入项目
