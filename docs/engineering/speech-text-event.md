# 旧 text-v1 契约（已被替代，不冻结）

2026-10-25：5aa9d7c1a9ff82ddc4506968b6701dcce063b6e6 中“语音发原文，Avatar按本地规则识别”的候选不再推进实施。当前服务也未实现该扩展；禁止把旧候选视为现有运行接口。

新候选为 [agent-action-v1 D1](agent-action-event.md)，设计见 [Agent动作接入](../design/agent-action-design.md)。Agent判断意图，Avatar仅校验结构化动作；真实Agent调用与可信语音轮次绑定尚未通过，新候选同样未冻结。

旧字段、示例与审查结果完整保留在上述Git提交与task#3历史节点。sourceEpoch、turnIndex、sentenceSeq及text.cancel不能直接当成Agent调用身份；去重、接入水位和取消需按新协议重新映射，不能机械复用。

现有声学接口仍见 [speech-events.md](../speech-events.md)。文档与交付流程见 [AGENTS.md](../../AGENTS.md)。

历史版本：[初稿](https://github.com/seamusmore/aria-avatar/blob/706ad76c6f9e1a6e680c6867a10edc0c61efbe21/docs/engineering/speech-text-event.md) · [修订稿](https://github.com/seamusmore/aria-avatar/blob/5aa9d7c1a9ff82ddc4506968b6701dcce063b6e6/docs/engineering/speech-text-event.md)。
