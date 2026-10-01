# 2026-10-01 订阅式解耦验收

用户要求：语音系统发布通用事件，Avatar 主动订阅，形象适配器属于 Avatar。首个接入为现有 Hermes/Qwen 链路。

## 实现

- Avatar 新增 `src/adapters/speech-events.cjs`，独立处理协议验证、源状态到内部状态、播放段映射与口型。
- Bridge 主动订阅 `/events`，收到合法快照后确认连接；断开闭嘴、退避重连、重新同步当前播放。源 reset 后等待新快照，再恢复同一未结束的音频。
- 主程序默认 `ws://127.0.0.1:18794/events`；配置入口为 `ARIA_SOURCE_URL` / `ARIA_SOURCE_ADAPTER`。
- 语音任务将两套发布端切为通用 SpeechEventPublisher，提供 Python 多消费者事件服务，并接入后端启动与恢复。具体部署记录由语音项目保管。
- mock、observe、两套跨项目验证脚本均切换公共事件；首版内部格式保留用于独立渲染测试。

## 自动验证：55 项通过

| 层次 | 数量 | 结果与证据 |
| --- | ---: | --- |
| 状态、订阅、重连及窗口单测 | 18 | `npm test` 全通过 |
| Cubism 独立渲染 | 13 | `app/.runtime/desktop-verification.json` |
| 独立 Chained 全链路 | 19 | `app/.runtime/chained-avatar-verification.json`，包含被测语音文件 SHA-256 |
| 原 Hermes 播放观察器全链路 | 5 | `app/.runtime/hermes-adapter-verification.json` |

全链路采用语音项目真实 Playback/观察器、通用 publisher、隔离 Python broker，以及 Avatar 订阅适配器、IPC 和真实 Cubism 嘴部参数。音频为静音合成 PCM，通过真实 WebAudio 排程和时钟执行。

重点通过：暂停位置保持、同一段恢复、取消后下一段、句间思考后继续、源掉线闭嘴和重连恢复；Avatar 停止订阅时播放器继续推进，零订阅者之后重新加入可从当前快照恢复口型。

## 桌面确认

新版 Avatar 已启动，模型可见且已加载。当前用户保存的模型为 Haru，界面显示「语音事件已订阅 · 自由待机」，生产服务健康检查显示 1 个订阅者。待机时语音源未连接属于正常状态。

语音任务通过官方接口激活当前后端，并实测停止事件服务后由后端自动拉起新进程。恢复后的健康检查再次显示 Avatar 的 1 个订阅连接。旧 18793 端口已无监听。

Hermes 桌面已执行内置 Reload desktop plugins，重载后的 Disk 插件清单显示 speech-chained 和 qwen-realtime-bridge 均启用。运行时激活与自动恢复证据见 `F:/hermes-speech/speech-events/deployment.json`。

语音项目另有 38 项发布端、服务及语音回归通过，记录在 `F:/hermes-speech/speech-events/verification.json`。两项联调覆盖软件播放与口型链路。物理麦克风试说、扬声器回声、人体感知同步及端到端 P95 延迟保持单独验收。

## 文档

[当前公共契约](speech-events.md) 为生效架构；旧方案与 2026-09-30 证据保留为历史，并已添加当前架构指引。
