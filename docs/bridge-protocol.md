# Avatar 内部状态协议 v1（含首版接入历史）

> **2026-10-01 更新：** 当前公共契约见 [语音事件订阅](speech-events.md)。本文件的 v/session/turn 格式及 schema 用于 Avatar 内部状态机和渲染测试；下文的 18793、ARIA_BRIDGE_URL 与语音侧适配器部署为首版历史。生产默认使用 18794/events，由 Avatar 主动订阅和转换。

消息结构见同目录 `bridge-protocol.schema.json`。会话、递增序号、当前 turn 和进度单调性由客户端状态机进一步验证。

Aria 是独立的形象客户端。任意语音系统都可以实现此协议。协议与 Hermes、Qwen、Live2D 解耦；语音系统内部通过适配层把自身事件转换成标准事件。适配层可以内置于应用，也可以作为插件或独立进程部署。

## 连接

第一版使用本机 WebSocket：接入方提供服务，Aria 连接 `ws://127.0.0.1:18793/avatar`。通过环境变量 `ARIA_BRIDGE_URL` 指定其他本机端口。服务器每次连接先发送 hello；新连接使用新的 session UUID。客户端断线即收口、回待机，并以 0.5–10 秒退避重连。协议为单向 JSON 文本事件，单条最大 16 KiB。

所有事件包含 `v:1`、字符串 `session`、从零开始严格递增的整数 `seq`。每次回答使用唯一 `turn`。事件名称为传输层约定，形象渲染实现可替换。

```json
{"v":1,"session":"connection-uuid","seq":0,"type":"hello"}
{"v":1,"session":"connection-uuid","seq":1,"type":"state","state":"listening"}
{"v":1,"session":"connection-uuid","seq":2,"type":"state","state":"thinking"}
{"v":1,"session":"connection-uuid","seq":3,"type":"state","state":"speaking","turn":"answer-uuid"}
{"v":1,"session":"connection-uuid","seq":4,"type":"progress","turn":"answer-uuid","positionMs":50,"rms":0.12}
{"v":1,"session":"connection-uuid","seq":5,"type":"interrupt"}
```

`state` 支持 idle、listening、thinking、speaking。speaking 从实际播放开始；progress 从实际播放端每 20–50ms 采样发送，positionMs 为本轮累计播放毫秒，rms 为归一化 0–1 音量。TTS 生成与音频到达时间应由适配层与实际播放时钟对齐。播放结束发送 idle；打断立即发送 interrupt，再发送下一状态。

250ms 没有进度时口型归零。hello 在每条连接上仅接受一次且 seq 必须为零。打断、结束或切换后关闭的 turn 在本连接内持续拒绝，新回答使用新 turn；重复 speaking 保留进度。过期序号、其他 session、倒退的播放进度和非法数值丢弃。断线重连后通过 hello 和当前状态重新同步。

## 暂停与恢复

可恢复的播放暂停保留当前 `speaking` 和 `turn`，立即发送当前位置的 `progress`，其中 `rms:0`；暂停期间位置保持不变。恢复后在相同 turn 继续发送实际播放振幅和单调递增位置。`interrupt` 表示本轮已经取消，客户端会永久关闭本连接内的该 turn，因此恢复暂停应使用 progress。确认用户插话后发送 interrupt，随后 listening/thinking；新回答使用新的 turn。

候选插话或疑似回声导致的可恢复暂停，也保留 speaking。此时切换到 listening/thinking 会关闭旧 turn；只有确认取消旧回答后才切换。无旧回答在播放时，用户发言可以直接进入 listening。

同一回答在句间进入 thinking 后再次播放时，也需要分配新的协议 turn；源系统可以在内部保留原回答编号。`turn` 标识一个可被取消的连续播放片段，适配器负责源回答与播放片段的映射。

适配器断线时语音系统继续独立工作。重新连接后发送当前状态快照；实际播放中的振幅继续按播放时钟产生，避免回放已过时的事件。形象客户端自行执行过期振幅闭嘴和连接恢复。

## 接入责任

- 语音系统：识别、推理、合成、播放，以及提供准确的播放事件。
- 适配层：把供应方事件映射为上述协议，处理服务端连接生命周期。
- Aria：连接、验证事件、恢复连接、渲染和口型。

`app/scripts/mock-bridge.cjs` 是独立参考服务，可用于接入前验证。它生成模拟振幅，运行时没有音频播放。
