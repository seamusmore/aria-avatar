# speech-events 文本扩展契约

> 历史方案，已由 Agent 动作设计取代。以下内容仅作技术追溯。

版本：`text-v1`，2026-10-25。状态：设计草案，待独立审查及用户或语音侧确认；尚未实现、未冻结。

本文定义现有 `speech-events` v1 的可选文本扩展。当前实现仍以 [语音事件协议](../speech-events.md) 为准；方案取舍、源码依据与动作规则见 [语义动作设计](../design/semantic-actions-design.md)。协作与交付遵循 [AGENTS.md](../../AGENTS.md)。

## 1. 职责与连接

语音提供方只发布已产生的文本和通用取消信息，不识别手势或表情。Avatar 在本地解释文本。复用 `127.0.0.1:18794`：发布者连接 `/source`，消费者连接 `/events`。消费者握手后只读，不能通过文本事件下发语音命令。本文不定义 `/control`。

文本按产生时刻驱动表现，可能早于实际声音。没有逐字同步、音频已播放或用户已听见的保证。`speechMuted` 专指 chained 的停止本轮朗读；系统音量为零、设备静音和麦克风静音不属于这个字段的含义。

当前版本只接受 snapshot/activity/playback/reset。新发布者不能直接给旧服务发送 text，否则会触发既有非法事件断连。基础协议仍为 version=1，但文本功能必须先协商 `text-v1`；仅保留版本号不构成兼容保证。

## 2. 能力协商与迁移

以下均为拟新增行为：

1. 新发布者发送 `{"type":"publish","protocol":"speech-events","version":1,"extensions":["text-v1"]}`。新服务通过既有握手和单源检查后，仅向请求该扩展的发布者返回 `published` 回执，带支持的 extensions 和本连接的 sourceEpoch。
2. 发布者继续发送现有 activity/playback/snapshot，不等待扩展协商来启动音频。收到合法回执前不得发送 text/text.cancel；1 秒未收到回执，本连接禁用文本扩展，保留旧语音路径。迟到回执不重新开启，下一次连接重新协商。旧发布者不要求处理回执，新服务也不主动给旧发布者发回执。
3. 新消费者发送 `{"type":"subscribe","protocol":"speech-events","version":1,"extensions":["text-v1"]}`。新服务首个 snapshot 带 extensions；只有服务支持且当前源已协商并提供初始 snapshot 时才包含 text-v1，否则为空。旧服务没有这些字段时，消费者继续显示状态与口型，禁用语义动作。
4. 文本和取消事件只投递给已请求扩展的消费者。已有消费者字段不变；所有事件仍使用各自连接的 streamId/seq，允许序号有间隔，但必须严格递增。
5. 源连接建立、断开或语义身份失效时，新服务广播 reset，随后广播当前 snapshot，包括文本能力与边界。源的初始 snapshot 未就绪前不转发文本。后续普通 snapshot 不改变语义边界。

发布者回执示例（不广播给消费者）：

```json
{"type":"published","protocol":"speech-events","version":1,"extensions":["text-v1"],"sourceEpoch":"e-7"}
```

新消费者快照示例：

```json
{"protocol":"speech-events","version":1,"streamId":"c-9","seq":0,"type":"snapshot","activity":"listening","playback":null,"extensions":["text-v1"],"textContext":{"sourceEpoch":"e-7","highTurn":12}}
```

无文本能力时 `textContext=null`。快照只含能力和轮次水位，不含任何历史文本、动作或待播语义。服务串行处理订阅注册、快照和后续广播，避免快照水位与事件交错。

消费者首次连接及 reset 后读取 highTurn 为接入水位：该水位及之前轮次的所有文本都不触发动作，即使后续收到该轮新句。下一轮再恢复语义。此处有意牺牲重连中途的部分表现，换取“不补播旧指令、不遗漏既往取消”的确定性；口型仍由当前播放快照恢复。普通周期 snapshot 不重新抬高接入水位。

推荐迁移顺序为支持扩展的服务、发布者、Avatar；协商允许其他顺序降级。回滚时先禁用发布者文本扩展，再回滚服务；即使旧服务已恢复，新发布者也因收不到回执而只发旧事件。现有语音进程、音频所有权和端口不迁移。所有安装与重启另行授权。

## 3. 标识与 text 字段

sourceEpoch 是服务为一次 `/source` 连接生成的不可复用随机标识。源重连、服务重启、宿主语音会话/用户归属切换必须结束旧连接并重新握手，获得新 epoch；不得把旧 epoch 的待发文本迁入新连接。它不是 Hermes 的聊天 session_id，也不是未来控制通道的 bindingEpoch。

重连时，发布者将仍在进行的旧输入及回复标为不可再发布语义；不能给同一个旧回复换新epoch继续发未来句。新epoch只从重连后新接纳的用户输入开始编号。音频可以依原路径继续播放，但文本能力缺席期间不缓存待补发内容。

语音侧在接纳一条通过既有准入检查的最终用户输入时分配 `turnIndex`，从 1 开始单调递增。`turn` 为该输入的原生或生成 ID，并同时绑定到它产生的助手回复；已有 `m.id` 与 `turn.id` 用本地关联表映射，不能直接当作同一值。无需等待助手任务创建才发布用户指令。重发同一输入必须沿用已分配的身份。

本候选版本的文本范围限于合格语音输入及其可明确关联的助手回复。键入消息、自主回复或无法关联到该输入的助手输出不发布 text；不能借用最近一次语音输入、播放 ID 或临时生成的 turnIndex 伪造关联。原音频与状态事件仍按原路径处理。扩展到非语音输入需要另行明确身份分配和生命周期。

| 字段 | 类型与约束 | 含义 |
| --- | --- | --- |
| type | 必填字符串 `text` | 文本事件 |
| sourceEpoch | 必填字符串，1–128 个 Unicode 码点 | 必须等于握手确认的当前源连接 |
| turn | 必填字符串，1–128 个码点 | 当前输入与回复的公共关联 ID，源连接内不复用 |
| turnIndex | 必填安全整数，1…2^53−1；布尔值不合法 | 本源连接中输入的递增序号 |
| role | 必填 `user` 或 `assistant` | 原文来源 |
| sentenceSeq | 必填整数，0…4095 | 同一轮、同一角色中的文本段号，从 0 递增 |
| text | 必填字符串，1–4000 个码点，trim 后非空，无孤立代理项 | 用户最终识别结果或助手稳定文本段 |
| final | 必填布尔值 | true 表示该段内容已稳定，绝非整轮结束 |

字符计数使用 Unicode 码点，Python `len` 与 JS `Array.from(text).length` 对合法 Unicode 字符串保持一致。字段不做字符串/数字/布尔值的隐式转换；标识区分大小写。除明确定义字段外不接受额外业务字段，防止扩展语义被静默误解。

每条发布端序列化 JSON 的 UTF-8 字节数还须 ≤7680，给现有 8192 字节传输上限留出余量；4000 码点只是另一项上限，两者同时满足。中文、emoji 或转义可先触及字节限制。超限文本直接不发布，保留原朗读；不能截取一句前缀来触发相反语义。首版也不在事件层分片，避免分片被当作完整指令。消费者不持久化文本，诊断默认只记标识、计数与错误码。

sentenceSeq耗尽时该轮停止发布后续助手文本，不能绕回0或伪装成新轮；turnIndex耗尽时关闭并重建元数据连接，只让后续新输入进入新epoch。发布者只需持有最新输入的语义身份，原音频任务可附带已失效身份，不再为历史轮保留新的映射缓存。

段号计数器由唯一发布器按 `(sourceEpoch, turnIndex, turn, role)` 持有，不属于单个 TurnText 或 TurnLease。同一输入下可确认的连续回复、多个 TurnText 共用助手计数器，依次使用 0、1、2，不重新从 0 开始；已取消或被替代的租约不得冒充连续回复。每个真实稳定段只分配一次段号，重复回调沿用原身份并在发布端抑制。分配后因校验、背压或发送失败而丢弃的段号仍已消耗，不复用、不补发；因此段号允许跳跃。用户段号仍固定为 0，计数器随最新输入替换，不保留历史轮次表。

发布端示例：

```json
{"type":"text","sourceEpoch":"e-7","turn":"u-13","turnIndex":13,"role":"user","sentenceSeq":0,"text":"招招手","final":true}
```

服务验证后，增加 protocol/version/streamId/seq 外层字段再广播。发布者不得伪造这四个服务端字段。

服务验证发布载荷时排除这四个字段；消费者先验证这四个外层字段，再对剩余业务载荷按同一字段表验证。textContext.sourceEpoch由服务生成，highTurn为服务已经接纳的最高语义轮次（text或text.cancel），不信任源snapshot提供的覆盖值。

用户仅发布已通过人声准入、非空、非回声的 STT final，sentenceSeq 恒为 0。partial 不进入语义输出。助手发布现有稳定分句回调产生的完整段，按产生顺序编号；一个回调可能含多个自然句，仍是一个稳定段、最多触发一个表情。尾段由既有最终 flush 补齐；不能再把 message.complete 全文重发。final=false 为兼容预留：字段仍校验，但服务与消费者丢弃，不更新轮次、去重或动作状态；本轮发布者不主动产生它。

## 4. 顺序、去重与有界状态

每个源只维护“最新输入”的语义轮次。新一轮不改变音频调度，却取代旧轮的语义表现；旧轮即使仍有后台输出也不再驱动动作。该选择适配连续口头指令，避免排队回复使 Avatar 执行过期指令。

服务和消费者各自维护：当前 sourceEpoch、最高 turnIndex、该轮 turn、两个角色的最高已处理 sentenceSeq，以及角色取消标记。内存是常量规模；不保存历史全文或所有已见 ID。最高轮次水位保留至连接/epoch 结束，不按冷却时间清掉，否则旧指令可能重新执行。

### 4.1 服务端处理

服务端没有消费者接入水位，也不验证发布者提供的 streamId/seq：这两个字段由服务生成，发布者不得携带。

1. 验证当前发布者握手、扩展能力、初始 snapshot 就绪、sourceEpoch 和业务字段。text 的 final=false 丢弃且不改变语义状态；错误按第6节处理。
2. `turnIndex < 最高轮次` 时丢弃；等于最高轮次时要求 turn 相同，并继续处理同轮后续段；大于时替换当前轮，清空两个角色的段号水位和取消标记。合法 text.cancel 同样可以建立更高轮次的拒绝边界。
3. 对 text，角色已取消或 `sentenceSeq ≤ 该角色最高段号` 时丢弃，否则接收并推进段号；用户只允许段号0。对 text.cancel，合并取消标记，all 不可降级或撤销。
4. 将接纳的事件封装 protocol/version/streamId/seq 后有序广播。快照 highTurn 取服务最高轮次，不能取发布者自报值。

### 4.2 消费者处理

消费者另外持有固定接入水位 `joinCutoff`，来自首次连接或 reset 后首个有效 snapshot 的 highTurn。普通 snapshot 和后续文本不抬高 joinCutoff；它与不断更新的最高轮次是两个独立变量。

1. 验证握手、协议、streamId 和严格递增 seq；reset 进入等待 snapshot。合法 envelope 的新 seq 可以推进传输接收水位，即使业务载荷畸形；但不能因此推进文本轮次或段号。
2. 验证能力、就绪状态、sourceEpoch 和业务字段。缺少能力、等待 snapshot、旧 epoch、text 的 final=false 均不驱动动作、不推进语义水位。
3. 对 text 和 text.cancel，`turnIndex ≤ joinCutoff` 均丢弃。该条件只用于消费者本次接入的历史边界，不能套用到服务端或替代最高轮次比较。
4. 对剩余事件，`turnIndex < 最高轮次` 丢弃；等于时 turn 必须相同，仍允许同轮后续段；大于时更新当前轮、清空角色段号与取消标记，并平滑退出旧轮语义动作。取消同样能建立更高轮次。
5. 按服务端第3步去重及合并取消，再交给动作规则。被优先级或冷却压制也算已处理，不因后来空闲而重试。

两端重复键均为 `(sourceEpoch, turnIndex, turn, role, sentenceSeq)`，streamId 不作为业务去重键。序号可跳跃，缺失文本不重传、不补播。同一键内容冲突保留首个已处理结果，不执行修正版；可只为两个角色最近一段保留摘要用于诊断，更旧重复统一记为重复。

例如服务接纳 user(13,0) 后，assistant(13,0)、assistant(13,1) 均属于合法同轮后续段。接入水位为12的既有消费者可依次处理这三段；此时新接入消费者从快照取得 joinCutoff=13，跳过轮13的所有后续语义，直到轮14。既有消费者的 joinCutoff 仍为12，不随最高轮次13变化。

服务端收到源显式 reset 时，广播 reset+snapshot，保留本连接最高轮次水位并将该轮两角色标为取消；发布者原轮作废，下一次最终输入使用更大的 turnIndex。连接更换才重置计数器。源停止后清空服务上下文，消费者恢复最新状态和当前播放；文本动作退出，不继续旧时间轴。

## 5. 取消扩展与停止朗读

既有 playback.cancelled 只有播放段 ID，既不能表达“尚未播放的回复被取消”，也不能可靠关联用户输入。因此增加通用 `text.cancel`，与 text 一起协商，并非语音控制命令。

| 字段 | 约束 |
| --- | --- |
| type | `text.cancel` |
| sourceEpoch、turn、turnIndex | 与 text 相同 |
| scope | `assistant` 或 `all` |
| reason | `speech_muted`、`interrupted`、`superseded`、`error`、`session_stopped` |

```json
{"type":"text.cancel","sourceEpoch":"e-7","turn":"u-13","turnIndex":13,"scope":"assistant","reason":"speech_muted"}
```

取消不带 sentenceSeq。同一轮重复取消幂等，all 比 assistant 强，不能降级或撤销。旧轮取消不影响新轮；即使该轮没有成功发送任何文本，取消仍建立水位与取消标记，阻止迟到文本。

speech_muted只允许scope=assistant；其余reason要求scope=all。取消结构不合法时按非text非法事件处理。文本事件中的未知额外字段与取消中的未知额外字段分别按各自错误边界处理。

| reason / scope | 明确触发 | 发布者与 Avatar 行为 |
| --- | --- | --- |
| speech_muted / assistant | stopReading 首次设置 speechMuted | 先禁止本轮后续助手文本，再发取消；退出该轮已发表情，拒绝迟到助手句。用户手势可自然完成，点击不受影响 |
| interrupted / all | 已确认的人声打断或远端明确 interrupted | 本地撤销旧轮全部发布资格，取消该轮用户手势及助手表情；候选人声不属于确认打断 |
| superseded / all | 新合格输入取代旧输入，或非连续回复取代旧租约且没有明确 interrupted | 先撤销旧轮并发送取消，再发布新输入。替代回复没有新合格输入时不另造语义轮，等待下一次输入 |
| error / all | 当前租约异常结束、text_changed/final_text_changed 或回复派发失败导致关联失效 | 撤销该轮语义资格并取消表现；不据此改写原音频错误处理 |
| session_stopped / all | 语音会话有序停止、dispose 或用户/会话归属切换 | 在关闭连接前尽力发送取消，不等待网络确认；随后关闭元数据连接。连接已失效时由断线/reset完成退出 |
| 不发取消 | 候选人声暂停后判定噪声；正常完成 | 不把 playback.paused 当取消，不恢复旧动作时间轴；正常完成后动作自然结束，保留水位，complete 不重复触发 |
| 连接恢复边界 | 服务/源断开或 reset | 退出全部语音动作，保留点击；等待新快照，旧语义不补播 |

多个触发同时发生时，有序会话关闭优先记 session_stopped，其次明确 interrupted、error、superseded；stopReading 单独使用 speech_muted。该轮已发 all 时后续同级取消可省略，已发 assistant 后发生 all 必须升级。没有旧有效语义身份时不虚构取消；有旧身份的新输入必须先取消旧轮，即使新轮文本可能随后被丢弃，也不能只依赖更高 turnIndex 隐式退出。

取消在音频操作旁同步更新发布资格，不等待远端 Hermes 中断确认才撤销表现资格；音频是否成功取消仍由原语音链路判断。仅在取消后又收到新的用户输入时开始新语义轮，不存在同轮“解除 speechMuted”。

发送 text 的失败允许丢失表现，不能阻塞 STT/TTS。取消若因连接关闭、发送异常或 bufferedAmount 阈值而无法进入有序发送链，发布者必须立即禁用本连接语义输出并关闭元数据连接，触发服务 reset，再自动重连；不得重传旧文本。若取消已进入 WebSocket 有序队列，后续文本不可越过取消。传输可靠性不等于实时送达保证；断线前已触发的动作最多持续其自身有限时长（最长3秒），检测断线后按退出规则结束。独立音频通道不随元数据故障停机。

## 6. 校验和错误边界

### 6.1 发布端自校验

每次发布前，发布器先核对当前连接已经协商 text-v1、epoch 有效、初始 snapshot 已发送。text 还要求输入准入和租约关联仍有效；被取消、speechMuted（仅助手）、重连失效或旧输入的文本在本地拦截。text.cancel 使用刚撤销的旧轮身份，不要求该轮仍有文本发布资格。再按第3、5节各自字段表检查必填字段、精确类型、枚举、安全整数、段号、Unicode码点长度、非空白文本及额外字段，拒绝发布端伪造 protocol/version/streamId/seq。

序列化一次并检查实际待发 JSON 的 UTF-8 字节数≤7680，发送的必须是同一份序列化结果。校验/序列化异常在元数据边界捕获；text 失败丢弃该段，不截断、不重试、不补发，已分配段号不回收。诊断默认只含身份、计数和错误分类，不记录原文。不得抛入 STT/TTS 主流程或等待消费者。

text.cancel 自校验失败或无法进入有序发送链时，按第5节立即禁用本连接语义并关闭元数据连接；不能带着失效取消继续发布。重连后仅新合格输入可恢复语义。队列、背压及超时上限沿用下述约束，不增加无限缓存。

### 6.2 服务与消费者错误边界

新服务仅对“握手已完成的当前发布者、合法 JSON 对象、type 恰为 text”的字段/文本字节校验失败采用丢事件而不断流。错误计数可观测，不向只读消费者注入伪状态。其余路径保持既有保护，包括畸形 JSON、非对象、未授权发布者、超大 WebSocket 消息、非法握手及其他事件校验失败。

| 诊断码 | 条件 | 行为 |
| --- | --- | --- |
| TEXT_FIELD_INVALID | role/标识/整数/final 类型或额外字段不合约 | 丢 text，维持连接 |
| TEXT_LENGTH_INVALID | 空白、非法Unicode、码点长度超限 | 丢 text，维持连接 |
| TEXT_BYTES_EXCEEDED | 完整发布 JSON >7680 字节，但未触发8192传输保护 | 丢 text，维持连接 |
| TEXT_STALE / TEXT_DUPLICATE / TEXT_CONFLICT | 旧epoch/旧轮/重复段/同轮ID冲突 | 丢 text，维持连接；不影响音频状态 |
| TEXT_CANCELLED | 当前角色已取消 | 丢 text，维持连接 |
| TEXT_EXTENSION_UNAVAILABLE | 未协商扩展却收到text | 丢 text、记录违约；合规发送端不会发送 |
| Protocol mismatch / Handshake required | 原握手失败或超时 | 原1008关闭行为不变 |
| Invalid event | 非text非法事件，包括畸形text.cancel | 原1008关闭，源丢失触发reset，避免取消失效后继续接收 |
| Source busy / Read-only subscriber | 双源或消费者发送消息 | 原1008关闭行为不变 |
| 传输消息过大 | 超过原8192字节上限 | 保留aiohttp保护，不能吞成普通text错误 |
| Slow subscriber / Subscriber unavailable | 队列满或写超时 | 原1013关闭该消费者，不阻塞发布者 |

新增诊断码是实现与验证用的分类，不承诺逐事件网络回执。text.cancel 的结构校验仍失败即断流；结构合法但旧轮/重复取消则幂等丢弃。服务不凭取消 reason 调用麦克风或播放器。

现有发布者 `send` 在 bufferedAmount≥16384 或连接异常时丢弃元数据，消费者队列上限32、写超时1秒。扩展沿用有界队列和非阻塞广播，不增加重传队列。增加文本可能使慢消费者更快断连，所以故障隔离的准确含义是“不等待消费者来运行音频”，不是状态与文本互不影响。

## 7. 可审查时序与后续验收

下列是拟实施验收用例，不是已执行结果：

| 场景 | 输入顺序 | 预期 |
| --- | --- | --- |
| 正常一轮 | snapshot highTurn=12 → user(13,0) → assistant(13,0) → assistant(13,1) | 用户指令一次；助手各稳定段最多一个表情，遵循仲裁 |
| 服务与接入水位 | 服务最高轮13；旧消费者joinCutoff=12，新消费者joinCutoff=13 → assistant(13,1) | 服务接纳同轮新段；旧消费者可处理，新消费者丢弃；所有joinCutoff保持不变 |
| 多段对象与丢段 | 同轮TurnText A段0 → 丢弃段1 → TurnText B段2 | 计数器归发布器，B不回到0；段1不重发 |
| 非语音输入 | 键入触发助手回复或无法绑定输入的回复 | 不发text，不借用上一语音轮；原音频与状态保持原行为 |
| 尾段 | 多次delta → 分句0 → complete尾段1 → 重复complete | 仅段0、1；无整段重发 |
| 重复/冲突 | (13,assistant,1) → 同键同文 → 同键异文 | 首次处理一次，其余丢弃 |
| 取消迟到 | assistant(13,0) → cancel(13,assistant) → assistant(13,1) | 已发表情退出，迟到句不触发 |
| 取消先到 | cancel(14,all) → user(14,0) → assistant(14,0) | 全部丢弃；新轮15正常 |
| 更晚输入 | user(14,0) → assistant(13,2) → cancel(13,all) | 轮14不被旧文本或旧取消影响 |
| 消费者重连 | 首快照highTurn=14 → assistant(14,2) → user(15,0) | 当前轮语义不恢复，轮15恢复；播放按快照显示 |
| 源重连 | reset → snapshot新epoch → 旧epoch文本 | 退出旧语义，拒绝旧epoch；不能重编号重发旧轮 |
| 非final | text(final=false) → 同身份final=true | 前者无副作用，后者首次处理 |
| speechMuted | user手势运行 → assistant表情 → stopReading | 助手退出且不再表现，用户手势按仲裁自然完成；不取消点击 |
| 畸形text | 合法握手 → role非法的text → activity → playback | 丢text，后两类继续；另验非法JSON仍断流 |
| 字节边界 | ≤7680、7681…8192、>8192的JSON | 分别按字段校验、text丢弃、传输保护处理 |
| 取消背压 | 取消时bufferedAmount超限 → 元数据断连 → 重连 | 不重播旧轮；独立语音保持原运行行为 |
| 点击抢占 | 手势运行 → 点击 → 新低优先级文本 | 手势平滑退出，低优先级文本丢弃，点击结束恢复最新状态 |

验证还需覆盖服务/发布者/消费者新旧版本组合、未知能力字段、Unicode双端长度一致、轮次和段号上限、重复取消、源reset后等待快照及断线时的parts恢复。

## 8. 冻结与实施边界

本契约是待确认候选版本。必须由用户或语音侧确认能力握手、sourceEpoch/turnIndex映射、text.cancel、接入水位策略与有限丢失语义，并记录所确认文档的准确提交。独立审查通过不代表对端已承诺实现。随后再选择仅chained或同时realtime的实施范围；当前设计没有替用户删除任何链路。

代码改动、插件安装与现有18794服务重启分别授权。text不以/control实现为前置；未来首次重启前保留阶段A稳定构建证据是部署约束。具体模块与实现验证范围见设计文档。
