# Agent 判断、Avatar 执行：接入设计 D1

2026-10-25，待独立审查及用户确认，接入选型暂定，未实现、未冻结。协议：[agent-action-v1](../engineering/agent-action-event.md)。流程与归档：[AGENTS.md](../../AGENTS.md)。原候选5aa9d7c保留为历史；其关键词识别方向被替代，不再请求冻结。

## 1. 已知事实与证据边界

本轮以 Avatar 产品基线 `d983795`、Hermes源码 `85db7c3a6886762773827598793b0b51ef4e3325`、语音源码 `e22d2385e272f8f696ea274fb85334738bd70a0c` 只读核验。源码工作区均无差异。桌面安装stamp仍为85db7c3a、builtAt=2026-10-06T14:59:04.049Z，但stamp不证明当前正在运行的进程。当前安装插件目录读取被权限拒绝，本轮没有更新其字节身份；之前阶段A证据不能冒充本轮实时结果。

实验报告：`reports/research/req-2-agent-action/REPORT.md`，附隔离脚本与原始JSON。未调用真实Agent/供应商、未访问用户会话、未安装插件、未启动服务或重启18794。结果不能证明语义准确率、实际语音延迟或实际模型动作。

| 源码位置 | 核验结论 | 对设计的约束 |
| --- | --- | --- |
| hermes_cli/plugins.py PluginContext.register_tool | 存在；按manager.scope_key登记工具与释放句柄 | 可作为候选，不代表当前会话已加载/启用 |
| tools/registry.py get_definitions/dispatch | 隔离实跑可得到函数schema和调用handler；非法name也可到达handler；任意dict返回被拒 | handler严格自校验，结果用JSON字符串；不要只相信schema |
| model_tools.py _execute_tool；agent/tool_executor.py | dispatch显式给task_id/session_id/user_task；middleware由运行时传turn_id/tool_call_id | 标识必须来自可信执行上下文，不能从args或用户文本补齐 |
| hermes_cli/middleware.py | 隔离实跑可接收注入的ID；middleware异常可能继续下游 | handler不能直接发送；桥接缺身份必须无动作，隔离host透传还需真实验证 |
| model_tools.py工具组装/toolsets.py | 目录受toolset、check、会话过滤与延迟工具发现影响 | registry schema成功不等于LLM已看见工具 |
| tui_gateway/contracts/events.py | message.start无payload；chained.submit有语音本地ID与session提交，但未获可信Agent turn对应证据 | 禁止按下一次start/同一session自动绑定；无证明禁用 |
| speech desktop/shared/core.mjs TurnLease/TurnText | 8组合成事件实跑：完整/拆分/半截/重复/引用标记均交给输出回调；取消发生在flush后无法撤回已发文字 | 当前没有标记剥离；直接加入标记存在进入TTS风险 |
| speech events_server.py | 白名单仅四类型，单/source、/events只读，消息8192、队列32、写超时1s；无动作认证 | 复用端口需新路径与认证，不直接发动作给旧服务 |
| renderer.js/body-interaction.js | 口型最终写入；gestureUntil、parts保存恢复存在 | 新仲裁需统一所有权，不能仅在renderer最后多写一次参数 |

## 2. 选型与接入阻塞

暂定选择插件注册工具 + 执行中间件封装身份 + 受认证动作桥。理由是语义结构与朗读文本天然分离，Agent能基于上下文选择零次或有限次调用，非法输出有独立拒绝结果。仍需提示和真实模型验证，LLM可能误判，不能保证全部句子正确。

| 路径 | 证据与优点 | 局限与延迟 |
| --- | --- | --- |
| 原生工具（暂定） | 实际库注册/schema导出/直接派发已实跑；不把动作写进TTS原文 | 真实Agent目录、调用和语音轮次绑定未证；工具发现与额外模型轮可能增加延迟 |
| 结构化动作标记（不选） | 可设想插件在进入TurnText前解析，但现行8个反例均无剥离 | 必须在首个delta前进入隔离解析状态；逐token匹配无法撤回已送TTS前缀，全文缓冲又增加整轮延迟；引用/伪造标记与真正意图难区分 |

若以后评估标记，必须由Agent输出独立受约束信封（例如完整JSON，speech和actions分字段），插件验证完整边界后才将speech交TTS。长度有上限、半截/畸形/取消整轮丢动作；重复有身份去重；引用中的标记不可执行。不能在Avatar里解析原文，也不能“流式先朗读，complete时再去掉标记”。本轮没有实现此解析器，也没有证明模型会稳定输出；不得把该路径当工具失败时的自动回退。

接入门槛G1：提供专用隔离Agent运行环境与可用模型身份，工具只注册到该环境，不加载当前用户会话；录下真实工具目录、LLM调用、插件回执和取消。

接入门槛G2：核实已支持的提交/事件扩展能证明语音submission与Agent turn的一对一关联，包括普通composer、#/speech、首句创建会话、自动续跑、并发键入与跨profile。当前源码没有给出可直接用的对应值。设计中的host admission proof只是必需的适配器职责，尚无已验证实现。若现有插件接口做不到，在不改核心边界内禁用，报告限制并另行决定接入方式；不能用时间窗口或模型回显nonce伪造可信关联。

接入门槛G3：证明角色密钥安全下发、隔离host中middleware ID透传与释放、现有18794进程架构可以承载新路径，取得语音源码修改/安装/重启各自授权。本轮授权仅设计与隔离实验，不满足这些上线条件。

## 3. 模块与调用时序

```mermaid
flowchart LR
  S[Chained STT final与准入] --> L[Agent LLM与会话上下文]
  L --> T[受约束gesture/expression工具]
  T --> P[插件校验与可信轮次绑定]
  H[宿主生命周期与提交证明] --> P
  P --> B[18794 actions认证与去重]
  B --> A[Avatar结构校验与仲裁]
  C[本地点击] --> A
  A --> R[姿态合成与parts所有权]
  R --> K[实际开始和结束回执]
  L --> V[原朗读文本通道]
```

语音host只负责STT准入、提交证明和停止/切换，不做语言理解。Agent上下文处理否定、条件、指代和表情意图；工具参数不携带原文。插件按运行时调用ID识别一次调用，检查绑定、speechMuted、限额和schema，异步有界发送；音频不等待动作结果。服务向Avatar只给不透明binding和turnIndex，不公开真实会话标识。

语义动作首版在合法调用到达后尽快执行，可能早于或晚于朗读；助手表情在同轮调用到达时生效，不承诺逐句或逐字声画同步。要求精确口播同步时需要额外的句子到播放段关联，这轮不从playback.id猜测。speechMuted只撤销表情；用户明确手势仍可执行。无工具调用表示无语义动作，不从普通文本补推断。

## 4. 上下文行为与错误例

以下是后续真实Agent测试的预期，不是本轮实测通过项。条件仅存在Agent会话上下文，不发给Avatar排程。系统提示要求明确歧义时询问，否定/引用/讨论动作不调用；条件跨轮超过5分钟或会话切换后须重新确认，模型上下文丢失时也重新确认。时间和会话边界由受信上下文提供给Agent，不靠Avatar语言解析；该条件理解仍需实测，不能由schema证明。

| 输入/上下文 | 预期Agent输出 | Avatar行为 |
| --- | --- | --- |
| “招招手” | avatar_gesture(wave,{}) | 经准入后wave一次 |
| “别招手，等我说开始再点头” | 当轮不调用动作工具，记录条件 | 无手势；不能偷跑wave或nod |
| 同会话随后“开始” | avatar_gesture(nod,{}) | nod一次 |
| “不要点头” | 不调用nod；需要撤销活动动作走可信取消 | 不靠识别“不要”处理 |
| “刚才那个再做一次”（上下文唯一是wave） | 新轮wave调用 | 新actionId；重发旧ID无效 |
| “那个动作”（无唯一上下文） | 澄清，不调用 | 无动作 |
| “他让我招手，这是什么意思？” | 解释，不调用 | 无动作 |
| 条件后换会话说“开始” | 无条件继承，澄清 | 旧绑定已失效 |
| 条件超过5分钟/上下文压缩丢失后“开始” | 重新确认 | 不存在待执行Avatar计划 |
| 助手确实道歉/提问 | 主动调用apology/question；不是只出现这些词就触发 | 对应表情，可被指令/点击压制 |
| 模型输出name=fly、priority=999、duration=999999或sessionId | 拒绝 INVALID_ARGUMENT，不执行，不重试任意参数 | 语音继续；记录枚举原因 |
| 模型误判但输出合法nod | schema无法识别语义误判；用户可新输入/点击打断 | 真实语义评测记失败，不伪装正确 |

## 5. 仲裁、恢复与模型参数

统一仲裁顺序：点击300 > 指令手势200 > Agent表情100 > 最新语音/空闲状态0。priority由工具种类/本地来源固定。每帧先选择所有者再合成，不能靠函数先后顺序实现。

高优先级到达即取得逻辑所有权，旧动作从当前贡献值最长400ms退出；新动作从当前可见姿态入场250ms。低优先级到达直接suppressed，不排队。相同优先级新动作取代旧动作；同事件重复不重新计时。手势同名实际启动间隔1500ms、表情同名2000ms，最多6/5项单调时钟水位；冷却只在实际started时记录，新轮重置，不以冷却代替ID去重。取消/自然结束恢复当时最新状态，不恢复旧状态快照；被打断一次性动作不续播。

覆盖15区点击、旧Head/Body和原生motion兼容入口。gestureUntil由统一仲裁适配层维护，旧motionFinish或异步回调必须验证generation/所有权，不能提前解除新动作。断线、模型更换、窗口销毁均走同一退出/释放路径。

parts以模型级令牌持有：第一次高级动作前保存原始基线；抢占转移原始基线和当前可见贡献，不把抬到一半的手臂当基线；旧所有者不能restore覆盖新动作；最终释放后平滑恢复一次。模型销毁仅清理旧模型。参数合成次序为基础motion/physics、最新状态、当前高级动作、口型；一次过渡也不能让两个所有者直接竞写。

播放器参数全部由Avatar维护，按模型min/max clamp。wave复用Haru现有招手的手臂/手型候选；nod、shake、tilt使用头部姿态；shy/bow使用脸红/躯干候选。五表情是独立固定动画预设，LLM无权提交角度、parts、强度或时长。默认时长见协议；参数幅度与视觉效果留实现自测，当前未验证。

保护集为模型getLipSyncParameters全部值加已知MouthOpen别名，手势/表情绝不写保护集；MouthForm若被模型列为lipSync也必须让位。缺少部分参数则降级只用剩余参数，receipt.completed的reason=DEGRADED；全部目标缺失则rejected/UNSUPPORTED，不启动空动画。缺parts可用头部降级，不能捏造不存在的手臂；UI和日志应能区分降级与完整执行。

## 6. 旧机制复用和失效条件

| 旧机制 | 新映射 | 不可直接复用之处 |
| --- | --- | --- |
| sourceEpoch | brokerEpoch + bindingId +角色租约 | 音频/source连接不是Agent身份或动作授权 |
| turnIndex与最高轮 | 可信Agent turn对应的服务轮索引 | 不能用ASR本地ID或下一个message.start替代对应证明 |
| sentenceSeq | ordinal/actionId/toolCallId | 动作不按文本句子计数；同轮工具可多次调用 |
| text.cancel | 结构化cancel，all/expression范围 | 不再依role=user/assistant文本段取消；speechMuted只撤表情 |
| joinCutoff | 每动作连接ready固定接入轮 | 新连接不补播当前轮；服务同轮后续仍可接纳 |
| 点击仲裁/parts恢复 | 新统一执行器 | 旧renderer直写路径必须适配，未实现时不得并用 |

## 7. 延迟测量和后续验证

记录T0=STT final准入（host单调时钟）、T1=Agent运行时实际工具调用（桥单调时钟）、T2=桥发送、T3=服务接纳、T4=Avatar第一帧实际动作、T5=终态。另记inputSpeechEnd以区分ASR延迟。用不透明traceId/actionId关联，不记录文本。T0和从Avatar回传started到host的T4ack在同一host时钟，可得端到端上界T4ack-T0；实际T4需双向ping的时钟区间换算，报告上下界与RTT，不输出虚假的精确毫秒值。TTL的时钟口径按协议；Date.now只作日志日期，不混入耗时相减。

真实麦克风端到端至少30次，按命令/条件/表情分类报告p50、p95、丢弃、误动作和unknown比例，同时报告模型/提供方/配置、语音首PCM及物理可听边界。延迟目标须结合实测确认，本轮没有真实数值；隔离注册和合成事件耗时不得充当T0→T4结果。

后续实施交付顺序（任务规划依据，不等于已授权开发）：

1. 接入验证补齐G1–G3，真实Agent和提交绑定证据；修订并确认准确协议提交。
2. 语音/插件桥实现工具、可信绑定、认证及/actions服务，自测取消/重连/上下文隔离；跨项目修改、安装、重启分别取得授权。
3. Avatar协议适配、动作执行器与统一仲裁，依确认协议可做离线开发；完整联调依赖上一步交付。
4. 开发自测和授权的端到端验收覆盖多轮条件、动作白名单、并发/取消/资源释放与延迟。独立版本测试另待用户指令。

不把阶段A或/control作为本设计技术前置；阶段A尚未通过，B–D继续不放行。req#2还有功能与端到端验收，不能仅凭task#3设计交付关闭需求。工具调用接入若验证失败，保留实验结果并调整候选，不退回无LLM的Avatar规则识别。
