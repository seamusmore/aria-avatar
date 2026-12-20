# Agent 动作协议 agent-action-v1（候选 D1）

状态：2026-10-25 新设计候选；未实现、未冻结。替代 `5aa9d7c` 的原文规则识别方向，与旧 `text-v1` 不兼容。准确提交由 task#3 交付节点记录。接入证据和限制见 [设计](../design/agent-action-design.md)；项目流程见 [AGENTS.md](../../AGENTS.md)。本文的 MUST 条件是后续实现要求，不是当前服务能力声明。

## 1. 责任与启用条件

Agent 的 LLM 根据会话上下文决定动作和表情；桥接层鉴别调用来源、绑定语音轮次并校验；Avatar 仅校验结构化请求和执行白名单动画。Avatar 不接收原文做意图识别，不用关键词、正则或标点推断情绪。模型不得写 Live2D 参数、选择目标会话、授予自己优先级或延长有效期。

首版仅 chained 的已准入语音及其 Agent 回复，键入消息、自动续跑、子 Agent 和 realtime 不驱动动作。必须同时满足：

1. 经独立实验验证的插件工具在目标 Agent 的实际工具目录中可见并可调用（包括可能的 tool_search 延迟发现）。
2. 有可信适配器证明 `profile + sessionId + agentTurnId` 对应当前这次语音提交，而非按“最近会话”“下一次 message.start”或时间相邻猜测。
3. 已认证的宿主、Agent 桥接和 Avatar 执行连接均协商 `agent-action-v1`，绑定、租约和时钟同步有效。

任一条件不成立，新能力关闭，语音继续。当前仅验证了实际库的隔离注册/派发和合成上下文；第1项真实 Agent 调用、第2项提交对应关系尚未通过。当前 `message.start` 没有 payload，不能给出 Agent turn ID；不得把语音本地 turn.id 直接当成它。

## 2. 模型可见工具

拟注册两个唯一工具名 `avatar_gesture`、`avatar_expression`，工具说明要求仅在当前用户意图或当前助手表达明确需要时调用；不明确则不调用并在必要时澄清。调用不代表动作已经开始。

| 工具 | 唯一参数 name（字符串枚举） | params | 模型不可提交 |
| --- | --- | --- | --- |
| avatar_gesture | wave、nod、shake、tilt、shy、bow | 必填空对象 `{}` | 会话/轮次/ID/优先级/时长/TTL/模型参数 |
| avatar_expression | apology、deny、approve、happy、question | 必填空对象 `{}` | 同上 |

两工具均为 object，`required=[name,params]`、`additionalProperties=false`；params 也为 object 且 additionalProperties=false。空参数集避免模型随意指定力度和持续时间。不能把布尔、数组或 null 当字符串/对象；拒绝额外字段，不悄悄忽略。

```json
{"name":"wave","params":{}}
```

```json
{"name":"question","params":{}}
```

插件 handler 必须重新严格校验参数。离线实测表明 registry.dispatch 本身可把不合 schema 的参数传到 handler。handler 只返回验证结果，不直接发动作；注册表要求兼容的返回格式，首版使用 JSON 字符串，不能任意返回 Python dict。

拟由 `tool_execution` middleware 使用运行时提供的 session_id / turn_id / tool_call_id 与绑定表生成信封。普通 handler 的 dispatch kwargs 当前只显式传 task_id / session_id / user_task，不能假定自动收到 turn_id/tool_call_id。middleware 调用下游一次、确认已授权执行成功并完成自身校验后才发送；无法证明身份则返回 UNBOUND，不执行动作。handler 本身无发送副作用，因此 middleware 缺失或异常回退不会越权发动作。已有 middleware 异常可能继续下游，这一失败路径必须回归验证；宿主隔离进程的上下文透传仍待验证。

工具在100ms本地交付预算内获得接纳结果，超时返回 `unknown` 并禁止自动重发；不等待动画播放完成。结果用 JSON 字符串包装以下对象：`{"status":"accepted|rejected|unknown","actionId":"…","reason":"…"}`。拒绝时 actionId 可为 null；accepted 只表示服务接纳，不能对用户声称已播放。后续执行回执是可观测记录，不自动注入新的 Agent 对话以免形成循环。

## 3. 传输、来源认证与角色

暂定在既有127.0.0.1:18794服务新增 `/actions` WebSocket 路径，不新增生产端口；基础 `/source`、`/events`、`/health` 保持原协议。选择独立路径是因为 `/events` 当前只读、需要真实执行回执，且 `/source` 只允许一个音频发布者。动作桥不能另开 `/source` 争用音频源。该方案需要语音项目实现和审查，当前服务没有此路径。

同进程不同路径不等于故障隔离：JSON校验、队列和发送必须有界且不阻塞语音；进程崩溃仍影响音频。握手版本为独立 `protocol=agent-action,version=1`，不得把动作伪装成 speech-events-v1 已支持的类型。

角色及权限：

| 角色 | 允许消息 | 不允许 |
| --- | --- | --- |
| host | bind、turn.begin、turn.cancel、speech.muted、unbind、lease.renew | 替 Agent 提交动作、确认执行 |
| agent | propose（运行时证明的动作调用） | 建立/更改绑定、取消整会话、选择优先级 |
| avatar | receipt、ping | 发布动作或绑定其他会话 |

每角色有独立、至少256bit随机令牌；令牌按安装实例及角色限定，使用宿主受保护的本地配置/现有认证IPC下发给该角色，禁止放URL、模型参数、日志、原文或公共前端配置。服务只绑定回环地址，Origin 还需允许列表；Origin/localhost 本身不构成身份认证。握手首帧5秒内完成，令牌常量时间比较，错误1008关闭、不回显令牌。没有可用的秘密下发与受保护存储时不得启用；本轮未实现或验证下发机制。禁止直接沿用当前接受 null/file Origin 的策略作为动作授权。

hello（示例令牌为占位；实际须替换为安全分发值）：

```json
{"type":"hello","protocol":"agent-action","version":1,"role":"avatar","token":"EXAMPLE_ONLY","capabilities":["agent-action-v1"]}
```

服务响应 ready，含新 `streamId`、seq=0、每次进程启动新 `brokerEpoch`、当前 bindingId/turnIndex（无绑定为null/0）、serverNowMs、角色允许的能力。avatar 的 ready 不包含原始 profile、会话ID、文本或任何活动动作列表。未获回执、协商超时或路径404，动作能力关闭，不尝试往旧路径投递。

同一绑定只允许一个 host、一个 agent 桥和一个 avatar 执行租约；第二个角色连接返回 BUSY，不强行踢走原连接。lease 每1秒续租，3秒未续撤销。取消和断线时立即失效；3秒只是网络静默的最坏探测上限，不承诺零延迟取消。所有连接都需每次重新握手，不恢复旧令牌之外的执行状态。

host用lease.renew续租；agent与avatar每秒发送ping，其有效认证连接的ping同时续该角色租约。服务端用自己的单调时钟记录收到时间；客户端提供的时间不能延长租约。重连更换streamId，旧连接迟到的续租/回执无效。角色密钥只授权预配置profileScope内的连接，不授予任意会话访问权；binding仍须单独证明。

### 控制消息字段约定

各消息同样只接受已定义字段，字符串长度上限128、ID和整数约束沿用第4/5节，reason为第7节枚举。客户端消息没有服务seq，按其已认证WebSocket连接顺序处理，不能自造streamId覆盖身份。

| 方向/type | 必填载荷（除type） | 处理 |
| --- | --- | --- |
| host→服务 bind | profileScope、sessionId | 尚不打开动作轮；服务返回bindingId与brokerEpoch；已有其他绑定则BUSY |
| host→服务 turn.begin | bindingId、agentTurnId、submissionProof | 撤旧轮后分配turnIndex；proof为受信适配器生成的对象，具体编码须G2实测后定稿，当前任何未识别proof一律拒绝 |
| host→服务 turn.cancel | bindingId、turnIndex、scope、reason | 撤销已打开轮次，不得取消未来轮 |
| host→服务 speech.muted | bindingId、turnIndex | 转为expression取消，整轮不可重新启用表情 |
| host→服务 unbind / lease.renew | bindingId | 前者撤销所有，后者只续当前host租约 |
| agent→服务 propose | bindingId、profileScope、sessionId、agentTurnId、toolCallId、kind、name、params | 内部字段来自运行时，匹配绑定后才分配actionId；另以本地预算限制发送，不能用模型身份 |
| 任一角色→服务 ping | nonce | nonce为本连接递增1..2^31-1整数；pong原样返回nonce、brokerEpoch、serverNowMs |
| avatar→服务 receipt | actionId、status、reason | reason为null或封闭错误枚举；第7节状态机约束 |

所有服务消息带protocol/version/streamId/seq/brokerEpoch。ready还带capabilities、bindingId、turnIndex、serverNowMs；无绑定时bindingId=null、turnIndex=0。服务向已连接Avatar广播binding（bindingId、turnIndex=0）、turn.begin（bindingId、turnIndex）、cancel、reset以及action；reset携旧bindingId和reason，随后禁用旧绑定；不传内部sessionId/agentTurnId。服务向请求角色返回result（requestType、bindingId、status、reason），propose的result另带toolCallId/actionId以关联并发调用；其他host操作串行在前一result后发下一条。所有result的status限定accepted/rejected/unknown；缺少result超时禁用绑定而不重发。协议时钟字段均为有限非负单调毫秒数，允许小数；seq/turnIndex/ordinal/version仍须严格整数。

## 4. 身份与绑定

内部绑定键为 `(brokerEpoch, bindingId, profileScope, sessionId, agentTurnId)`；只有受信宿主适配器提供可验证的语音提交证明才能打开一轮。brokerEpoch、bindingId 均为服务生成的128bit随机十六进制字符串。profileScope/sessionId/agentTurnId 长度1–128字符，不能从模型 args 获取，也不向 Avatar 暴露。

`turnIndex` 是服务在该 binding 内分配的严格递增整数，首轮1；上限2^31-1，耗尽则重绑定。host 的 turn.begin 必须有与可信 Agent 运行上下文匹配的提交证明；具体 proof 在接入实验通过前是未实现适配器边界，不以猜测字段补齐。无证明拒绝 UNBOUND，即使工具调用本身合法。

agent 的 propose 带运行时 toolCallId 和上述内部身份，服务校验与当前唯一绑定一致，再分配 `ordinal`（同轮1–64）与 actionId。actionId 是 `bindingId:turnIndex:ordinal` 的规范拼接；同一 toolCallId 只能有一份规范参数。服务缓存同轮至多64项，超额拒绝 RATE_LIMIT，不淘汰仍可重发的同轮去重项。

模型参数中伪造的 sessionId/priority/ID 等直接被 schema 拒绝。服务身份以连接凭证及绑定为准；任何“模型说这是本轮”都不作为证据。profile切换、会话切换、新输入、取消、停止、租约失效先撤销旧身份再开放新轮，撤销后的晚到调用拒绝 STALE_TURN。

## 5. 服务到 Avatar 的动作信封

下表描述 `action` 的全部字段；禁止额外字段，JSON帧最多4096 UTF-8字节，传输帧上限8192。无 NaN/Infinity，所有整数排除bool和浮点。所有消息按连接FIFO，服务给每连接连续seq（0起）；字段类型不符合时拒绝执行。

| 字段 | 约束/产生者 |
| --- | --- |
| type/protocol/version | action / agent-action / 严格整数1 |
| streamId / seq | 当前连接随机流ID / 单调连续非负整数，ready之后首事件1 |
| brokerEpoch / bindingId | 当前实例/绑定服务生成ID，32个小写十六进制字符 |
| turnIndex / ordinal | 1..2^31-1 / 1..64，服务分配 |
| actionId | 规范拼接身份，与字段一致 |
| kind / name / params | gesture或expression；对应第2节枚举；params空对象 |
| priority | 服务由kind固定：gesture=200、expression=100；模型无权选择 |
| durationMs | 服务固定表值，不能被重发延长；含入场/退出，总长≤3000 |
| deadlineMs | 服务单调时钟的最晚开始时刻=服务接纳时间+1500ms |

```json
{"type":"action","protocol":"agent-action","version":1,"streamId":"11111111111111111111111111111111","seq":2,"brokerEpoch":"22222222222222222222222222222222","bindingId":"33333333333333333333333333333333","turnIndex":2,"ordinal":1,"actionId":"33333333333333333333333333333333:2:1","kind":"gesture","name":"wave","params":{},"priority":200,"durationMs":3000,"deadlineMs":82500}
```

时长表：wave=3000、nod=1400、shake=1400、tilt=1400、shy=2000、bow=1600；apology=2000、deny=1000、approve=1500、happy=1500、question=1200ms。这些是设计上限/起点，视觉尚未验证。模型不支持时拒绝或按设计的参数降级，不伪称完整动作已完成。

TTL表示最晚开始，开始后按 durationMs 结束；过期不排队、不补播、不重试。桥接自身调用结果超过100ms本地预算或身份已经撤销时不补发。点击/高优先级压制的事件直接丢弃并回执 suppressed。

## 6. 顺序、时间、幂等与重连

服务端先校验握手/角色/格式，再查绑定与可信轮次，再做toolCallId去重，最后分配序号并投递。同一调用同参数返回原接纳结果；同ID不同参数拒绝 ID_CONFLICT。桥连接重建不继续原轮；服务重启更换brokerEpoch，旧缓存失效但旧binding不可用，不能通过清空缓存重播。

Avatar顺序：校验外层流/连续seq → brokerEpoch/binding → 接入水位/当前轮/取消墓碑 → ordinal与actionId → schema/截止时间/能力 → 仲裁。拒绝的合法事件也消费ordinal，不因未播放重试。已见 actionId 的重复不延长时长，回原状态；同ordinal不同内容关闭动作流。每轮至多64条记录，旧轮用最高turnIndex整体拒绝，内存有界。

ready固定 `joinCutoff=currentTurnIndex`，该轮及更早的动作均跳过，等待下一轮turn.begin；不是每条事件都移动接入水位。已在线消费者允许同一新轮的后续动作。服务不采用消费者的≤水位规则去过滤自己的同轮后续调用。新轮旧动作平滑退出、清除同级冷却；取消范围永远不能撤销未来轮或点击动作。

时钟不能直接相减不同进程的performance.now/monotonic。Avatar发送ping记录本地L0，服务pong带发送时刻S，客户端收到记L1，则此刻服务时间保守区间为 `[S,S+(L1-L0)]`；随本地单调时间推进区间，使用上界判定deadline（宁可提前丢弃）。每秒刷新，RTT>250ms或样本超过2秒则暂停新动作并退出已有语音动作，直到有效同步；恢复同步也不补发被丢弃事件。系统睡眠/单调时钟异常触发断开重握手，进入新接入水位。服务实例变化时丢弃全部旧时钟样本。

## 7. 取消、回执与故障

可信宿主在本地先撤销轮次并停止对应呈现，再把取消送服务；不能等网络回执才停止。Agent完整回复结束只关闭进一步提交，不提前结束已启动动画；新输入/中断/会话停止等按下表撤销。

| 触发 | 服务事件与影响 |
| --- | --- |
| 新准入语音/确认中断 | cancel(scope=all,reason=superseded/interrupted)旧轮；旧gesture/expression退出；然后开新轮 |
| stopReading / speechMuted | cancel(scope=expression,reason=speech_muted)，该轮后续expression拒绝；gesture仍可按当前用户指令执行 |
| Agent异常、提交失败、会话切换/停止 | cancel(scope=all,reason=error/session_changed/session_stopped)并封闭轮次 |
| source/host/agent/Avatar连接失效、租约过期 | 撤销绑定，reset；退出动作并要求重新绑定/下一轮；不影响独立点击 |
| 用户撤销未来条件 | Agent更新上下文，不给Avatar发送定时任务；若当前动作需撤销走可信取消路径 |

cancel/reset信封同样含protocol/version/streamId/seq/brokerEpoch/bindingId；cancel另含turnIndex、scope与reason。scope为all或expression；取消同轮可从expression升级all，不可降级。接入水位覆盖动作与取消；reset无论水位如何都失效当前绑定。取消先到则保留当轮墓碑，后到的动作丢弃；传输/seq断裂视同连接失效，不忽略丢失的取消。

```json
{"type":"cancel","protocol":"agent-action","version":1,"streamId":"11111111111111111111111111111111","seq":3,"brokerEpoch":"22222222222222222222222222222222","bindingId":"33333333333333333333333333333333","turnIndex":2,"scope":"all","reason":"interrupted"}
```

Avatar 的 receipt 只允许来自当前执行租约，带actionId、状态和可选枚举reason；无原文。状态流转：received → started → completed；或 received → suppressed/rejected/expired；started → cancelled/failed。started在实际参数合成首帧发生时发送，completed在退出/parts归还后发送。received不等于播放，服务accepted不等于received；无回执记unknown，禁止重复驱动。重复回执幂等，不允许从终态倒退。状态不适用于合法动作的旧连接回执须丢弃。

```json
{"type":"receipt","actionId":"33333333333333333333333333333333:2:1","status":"started","reason":null}
```

服务接纳后500ms未收到received记 DELIVERY_UNKNOWN，超过deadline仍无started记 START_UNKNOWN；started后durationMs+1000ms无终态记 EXECUTION_UNKNOWN。诊断超时不代替真实取消/完成，不引发重试；晚到且仍匹配身份的回执只修正观测记录，不能使动画重启。

receipt.reason限定null或SUPPRESSED、EXPIRED、UNSUPPORTED、STALE_TURN、INTERRUPTED、DISCONNECTED、INVALID_ARGUMENT、EXECUTION_FAILED、DEGRADED；自然completed用null，参数降级完成用DEGRADED。cancel.reason使用本节表的取消原因，并允许disconnected/lease_expired；不回显任意异常字符串。started/received时reason必须null。

每连接发送队列≤32；写超时1s或溢出关闭1013并撤销该动作绑定，不静默丢cancel；语音队列独立，动作处理不await音频。无效已认证propose字段返回 INVALID_ARGUMENT，保持动作连接和语音；非法认证/角色、非对象JSON、超大帧、无效流身份则关闭动作连接1008（超帧可1009）。错误码还包括 UNBOUND、STALE_TURN、UNSUPPORTED、ID_CONFLICT、RATE_LIMIT、EXPIRED、SUPPRESSED、UNAVAILABLE。日志只记录不透明ID、枚举错误、计数及耗时，不记token、原文、其他会话内容。

## 8. 兼容与验收

旧客户端不协商/actions，旧声学事件保持原行为；新客户端遇到旧服务关闭动作能力。禁用插件动作开关先撤销绑定、退出动作并释放parts，再移除工具/schema/提示段/中间件及动作连接；恢复原语音，不回退到Avatar文本识别。服务、桥和Avatar的能力开关均默认关闭，三端任一未通过版本核验不得部分开启。

必须验证：真实Agent可见工具和调用；可信语音提交关联与跨profile隔离；旧轮迟到、64条上限、双执行者、重复冲突、点击抢占、speechMuted、取消丢失、网络重连/服务重启不补播；started对应真实首帧、parts归还、口型隔离、无参数模型降级；畸形消息不破坏语音；完整端到端语音延迟。当前上述实现验收均未执行，D1不能据隔离库实验冻结。
