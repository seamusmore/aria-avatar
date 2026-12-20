# 语音事件订阅与职责边界

2026-10-01，按用户确认的订阅方向改造。本文件为当前架构。

```text
Hermes Agent ←→ 语音系统：采集、ASR、对话转接、TTS、实际播放
                     └─ 通用事件服务 /events
                             ↑ 主动订阅
Avatar：源适配器 → 内部状态/口型 → Live2D 渲染
```

语音系统发布 activity 与 playback 数据。Avatar 的地址、模型、口型参数和状态映射由 Avatar 管理。其他消费者也可订阅同一服务。Avatar 的开关、换装、连接失败及慢消费者与音频执行隔离。

## 启动与接入

运行根目录 `start-aria.cmd`，或在 app 目录执行 `npm start`。默认订阅 `ws://127.0.0.1:18794/events`，语音系统负责启动事件服务。服务缺席时形象仍能展示和待机，客户端自动重连。

`ARIA_SOURCE_URL` 指定本机事件源，`ARIA_SOURCE_ADAPTER` 默认 `speech-events`。其他系统的源适配器在 Avatar 的 `app/src/adapters` 添加并在 index 注册，接口为 subscription、accept、reset、ready；相同公共协议的源可直接复用。运行时无需导入 Hermes 项目，跨项目导入仅用于开发集成测试。

## 公共协议

连接后消费者发送：

```json
{"type":"subscribe","protocol":"speech-events","version":1}
```

服务先发当前快照；每个连接独立 streamId，seq 从 0 严格递增：

```json
{"protocol":"speech-events","version":1,"streamId":"unique","seq":0,"type":"snapshot","activity":"listening","playback":null}
{"protocol":"speech-events","version":1,"streamId":"unique","seq":1,"type":"activity","activity":"thinking"}
{"protocol":"speech-events","version":1,"streamId":"unique","seq":2,"type":"playback","playback":{"id":"source-segment","status":"playing","positionMs":50,"rms":0.12}}
```

- `activity`：idle、listening、thinking，可以与实际播放并存。
- `playback`：id、status（playing/paused/ended/cancelled）、positionMs、rms。播放时每 20–50ms 更新；时间与振幅来自播放器。暂停保持 ID 和位置、rms=0；结束/取消后新播放段使用新 ID。
- `snapshot`：activity 加当前 playback，空播放为 null。播放途中加入时反映当前进度。
- `reset`：源断开或重置，消费者闭嘴并回到待机。

订阅连接保持只读。服务独立处理慢消费者并限制队列。

## Avatar 侧转换

`src/adapters/speech-events.cjs` 验证协议和顺序，将 playing/paused 映射为 speaking，暂停口型归零；播放结束时回到最新 activity。cancelled 关闭播放段，迟到样本被丢弃。adapter 负责源 ID 到内部 turn 的映射。

`src/bridge.cjs` 管理订阅和重连，合法快照到达后显示「语音事件已订阅」。断开立即闭嘴，重连等待新快照，重试间隔 0.5–10 秒。250ms 无有效播放样本则口型归零。`bridge-protocol.schema.json` 描述内部状态格式，`avatar-events` 兼容适配器用于独立渲染验证。

## 验证

- `npm test`：订阅、快照、暂停/恢复、取消、乱序、重连、断开、状态机和窗口位置。
- `npm run verify`：内部状态到真实 Cubism 参数的独立验证。
- `npm run verify:chained`：真实 Playback、通用 publisher、Python 服务，经 Avatar 订阅驱动 Cubism。
- `npm run verify:hermes`：另一条 Hermes 播放观察器的通用订阅链路。
- `npm start -- --smoke`：加载模型，保存截图与结果并退出。

语音集成测试使用 `HERMES_SPEECH_ROOT`（默认 `F:/hermes-speech`）和 `HERMES_SPEECH_PYTHON`（安装 aiohttp 的运行时）。测试通过隔离端口、静音合成 PCM 与真实 WebAudio 时钟运行，报告位于 `app/.runtime`。物理麦克风、扬声器与端到端延迟另行验收。

纯模拟源：运行 `npm run mock`，另一个终端设置 `$env:ARIA_SOURCE_URL='ws://127.0.0.1:18795/events'` 后启动 Aria。`node scripts/observe.cjs` 记录生产事件，默认两分钟，`ARIA_OBSERVE_MS` 可调整时长。

首个提供方位于 `F:/hermes-speech/speech-events`，独立 Chained 与原播放观察器均发布通用协议。官方 Hermes 源码保持只读。

## 拟新增动作能力（未实现）

原text-v1原文识别候选已被替代，不冻结。新候选见 [agent-action-v1](engineering/agent-action-event.md) 与 [Agent动作设计](design/agent-action-design.md)：Agent判断，Avatar只执行。暂定同18794新增认证/actions路径，保留/source单音频源和/events只读；当前服务不支持该路径或动作事件。真实Agent调用与语音轮次关联未验证，未实现、未冻结，不允许直接投递给当前旧服务。

2026-10-25 源码核对的提供方实际入口为 `hermes_speech_plugin/events_server.py` 与 `desktop/shared/events.mjs`；上文 `speech-events` 目录是历史位置。源码基线 `e22d2385e272f8f696ea274fb85334738bd70a0c` 不代表安装构建，运行状态须单独验证。
