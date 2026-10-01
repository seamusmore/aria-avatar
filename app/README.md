# Aria desktop

> **当前版本：2026-10-01 订阅式解耦。** Avatar 主动订阅 `ws://127.0.0.1:18794/events`，通过 `ARIA_SOURCE_URL` 配置，适配器在 `app/src/adapters`。当前启动、接入和测试说明见 [语音事件订阅](../docs/speech-events.md)。下文保留首版验收历史，其中 18793、ARIA_BRIDGE_URL、AvatarPublisher 和语音侧形象适配器描述属于旧版本。

## 第一版历史记录

Electron 桌面形象应用，连接任意实现 [通用形象事件协议](../docs/bridge-protocol.md) 的本机服务。

## 运行

在本目录执行：

```powershell
npm install
node scripts/setup-sample.cjs
npm start
```

另开终端执行 `npm run mock` 可验证监听、思考、说话、打断和重连。模拟服务只产生事件。真实语音接入需由对应系统提供实际播放时钟和振幅。

窗口顶部 ARIA 区域可拖动；“换装”选择本地 `.model3.json`；“—”隐藏到托盘。托盘支持显示、置顶、模型选择和退出。设置和 Chromium 运行数据存于 `app/.runtime`。可用 `ARIA_BRIDGE_URL` 设置本机 WebSocket 地址。

## 模型与运行时

本机已安装两款官方示例：`models/Haru/Haru.model3.json` 和 `models/Shizuku/runtime/shizuku.model3.json`。在窗口“换装”中选择对应文件即可切换。Shizuku 官方下载页为 https://www.live2d.com/en/learn/sample/shizuku/，原始压缩包、ReadMe、来源与 SHA-256 均保存在其模型目录。2026-09-30 Shizuku 已通过 13 项渲染检查和 16 项 Chained 联调；口型参数按模型 LipSync 定义读取，兼容其旧式参数名。

模型提供 Head/Body 点击区域时，点头部显示短暂表情，点身体播放 TapBody 动作。模型自带音效统一关闭，声音由接入的语音系统提供；说话与打断期间口型仍由桥接事件控制。

setup-sample 从 Live2D 官方 CubismWebSamples 获取 Haru 示例，从官方 Cubism 服务获取 Core。源码、模型与 Core 各自适用上游许可；发布前核实对应许可。下载资源保存在本机并记录来源和 SHA-256，应用运行时使用本地文件。已有模型可通过换装加载，需保留模型资源的相对目录结构。

## 验证与范围

`npm test` 验证打断、迟到事件、顺序、异常数值、口型超时和真实 WebSocket 重连。`npm start -- --smoke` 启动窗口，10 秒后保存 `.runtime/smoke.json` 和 `.runtime/smoke.png` 并自动退出。

2026-09-30 已通过 10 项自动测试。`npm run verify` 完成 13 项真实窗口检查，覆盖状态、实际 Cubism 口型、暂停/恢复、打断、超时和重连，结果在 `.runtime/desktop-verification.json`。Electron 实际加载 Haru 及两张纹理，截图已检查。验证窗口使用独立运行目录，可以与日常形象同时运行。

开发环境中的 `npm run verify:hermes` 验证外置 Hermes 播放观察器、独立适配器与 Aria 的完整通路（5 项检查，真实 WebAudio + 静音合成 PCM）。测试脚本默认从 `F:/hermes-speech` 加载适配器，可用 `HERMES_SPEECH_ROOT` 替换。正式应用保持通用协议客户端。

`npm run verify:chained` 验证新增独立 Chained 入口的实际 `Playback` 与 `AvatarPublisher`，2026-09-30 通过 16 项检查，覆盖聆听/思考、播放口型、暂停位置稳定、续播、发布端断线重连、打断后下一轮，以及同一回答句间思考后的继续播放。使用真实 WebAudio、静音合成 PCM、隔离的桥接端口与实际 Cubism 口型；结果及语音侧源码 SHA-256 在 `.runtime/chained-avatar-verification.json`。该检查覆盖播放端到形象端，麦克风识别、实际声卡出声与人声回声仍需单独实测。

Hermes/Qwen Chained 适配器位于 `F:\hermes-speech\avatar-adapter`。2026-09-30 已重启 Hermes 并核实新版外置插件加载。通过 Hermes 现有回复的“朗读”按钮，观察到真实播放的 thinking → speaking → idle、592 帧振幅数据，以及点击 Stop 后形象闭嘴恢复待机。记录位于 `.runtime/live-observation.json`；连接建立和释放也会发送 interrupt，因此该文件的 interruptions 数量包含连接重置。

窗口首次在当前屏幕中央显示，并保留任务栏入口；拖动后的新位置会保存。显示器移除或保存位置失效时自动回到可见屏幕。托盘菜单“移到当前屏幕中央”可以找回窗口。实际桌面截图确认 Haru 全身可见，根目录 `start-aria.cmd` 可重新打开窗口。运行 `node scripts/observe.cjs` 可记录后续真实事件，每次写入独立的带时间戳文件，默认两分钟；环境变量 `ARIA_OBSERVE_MS` 可以指定记录毫秒数。

语音对话自动播放与插话的真人验收仍在进行。麦克风聆听映射、GPT-Live、实际扬声器同步/P95、定制形象和视频通话属于后续接入工作。
