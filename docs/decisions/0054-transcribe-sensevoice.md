# 0054 口播转写用 SenseVoice，不用引擎自带的识别

- 状态：已采纳
- 日期：2026-12-09

## 背景

0049 定了"口播的逐词时间用引擎自带的识别"，HyperFrames 带的是 whisper.cpp。0098 要在本机把录音转成文案，2026-12-09 在本机实测 001 的录音（CPU、8 线程、照常负载）：whisper large-v3-turbo 转 2 分钟要 41 分钟，整条 11:48 估约 4 小时；SenseVoice-Small（sherpa-onnx）整条 35 秒。前 2 分钟两边的中文质量相当：23 句里 9 句不一样，多是数字写法和重录处的半截字，真错字各一两处。HyperFrames 只编 CPU 版 whisper.cpp，要用显卡得自己装 CUDA、自己编。

## 决定

- 口播转写由素材插件自己跑 SenseVoice-Small（sherpa-onnx 的 npm 预编译包 `sherpa-onnx-node`，int8 的 2024-07-17 版，silero VAD 切段），在 CPU 上跑，不经引擎
- 句子按 SenseVoice 自带的标点切，起点取句中第一个字的时间，终点取 VAD 段的结束或下一句的起点；逐字时间只有起点
- 不用 HyperFrames 的 `transcribe`，也不用显卡

修订 0049 里"口播的逐词时间用引擎自带的识别"一句；0049 的其余照旧。

## 理由

- 速度差两个数量级，whisper 在 CPU 上转一条口播要几小时，没法用
- SenseVoice 自带标点和数字归一，正好接"文案照录音写、只改错字"
- npm 预编译，不编译、不要系统权限，模型约 230 MB；whisper 要 cmake 编译、模型 1.5 GB

## 代价

- 多一份不跟引擎走的东西要维护，引擎的识别升级了也不自动跟上
- 模型用 FunASR 模型开源协议：要注明出处和模型名，"无理贬低、恶意抹黑"模型的自动失去许可，阿里能单方改协议（vendor-terms）
- 每个字只有起点，句子终点是估的
