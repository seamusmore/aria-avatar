# Aria 实施与验收状态

更新时间：2026-09-30 22:10（北京时间）。原方案中的冻结日期为历史记录；用户已授权实施。

## 已实现

- 独立 Electron + Live2D 形象，Haru 本地模型实际可见，透明置顶，拖动、托盘、模型选择。
- 记忆窗口位置；已移除显示器上的旧位置回到当前屏幕；托盘提供居中找回；任务栏保留入口。
- 独立协议客户端：事件验证、口型过期保护、打断后拒绝旧片段、断线重连。
- 语音系统侧的首个适配器，以及新增独立 Chained 入口的发布器。形象生产代码只依赖通用协议。
- 模型提供 Head/Body 点击区域时支持表情与动作反馈，模型附带音效关闭，口型继续受语音事件控制。

## 已验证

| 检查 | 结果 | 边界 |
| --- | --- | --- |
| `npm test` | 10 项通过 | 状态机、真实本地 WebSocket、窗口位置恢复 |
| `npm run verify` | 13 项通过 | 模拟协议事件，经 IPC 到实际 Cubism 参数；包括暂停、恢复与打断 |
| `npm run verify:hermes` | 既有 5 项通过 | 外置旧播放观察器、真实 WebAudio、静音合成 PCM |
| `npm run verify:chained` | 16 项通过 | 新独立 Chained 的实际 Playback/AvatarPublisher、真实 WebAudio、隔离 relay、实际 Cubism 口型 |
| Hermes 现有回复“朗读” | 已观察真实播放与点击 Stop 后闭嘴 | 本次操作没有替代麦克风自动对话验收 |

最新 Chained 报告：`app/.runtime/chained-avatar-verification.json`，含测试时语音侧源码 SHA-256。联调修复了发布连接恢复后重用已关闭 turn、同回复句间思考后重用已关闭 turn 两个问题。

已核实 `F:\hermes-speech\desktop-chained-plugin\installation.json` 所列文件哈希与安装文件一致，源码构建的 `plugin.js` 与 `F:\hermes\desktop-plugins\speech-chained\plugin.js` 字节一致；安装版包含播放片段编号修复。22:09 的最终 16 项联调再次通过。

后续实时记录为 `app/.runtime/live-observation-*.json`。记录到新的实际播放和中断后下一轮播放；记录文件本身无法辨别事件来自按钮朗读还是麦克风自动对话，因此保留来源待核对状态。

## 仍需验收或决定

- 新入口真实麦克风 → 识别 → 回复 → 播放 → 插话 → 下一轮的完整现场验收，以及音箱回声下的暂停/恢复体验。
- 物理扬声器与画面同步误差、首帧延迟的重复样本与 P95。现有静音联调只验证软件播放时钟和渲染。
- 正式模型方向、资产与预算，见 `model-selection.md`。当前美术为示例模型。
- Vidu 视频通话属于原方案后续阶段，尚未接入。

## 日常打开

根目录 `start-aria.cmd` 打开形象。Hermes 使用“独立语音”面板；形象中继由 `F:\hermes-speech\avatar-adapter` 提供。首次启动语音前，由用户在面板中开启麦克风。
