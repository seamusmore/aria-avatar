# 旧文本规则设计（已被替代）

2026-10-25：原文交给 Avatar 做关键词/正则意图识别的核心方向已被替代，不再作为现行设计，也不再请求冻结 5aa9d7c。

现行候选见 [Agent动作接入设计 D1](agent-action-design.md) 与 [agent-action-v1协议](../engineering/agent-action-event.md)。语义判断由 Agent LLM 承担，Avatar只校验执行；新设计尚待真实接入验证、独立审查与用户确认。

历史全文保留在提交 5aa9d7c1a9ff82ddc4506968b6701dcce063b6e6 的本路径；初稿为706ad76c6f9e1a6e680c6867a10edc0c61efbe21，审查节点保持不变。历史审查证明当时文档经过复核，不证明架构满足语义理解需求。

旧去重、取消、仲裁、parts所有权仅可在重新映射为可信Agent调用身份后复用，具体失效条件见新设计第6节。规则表不再保留于当前实施文档；需要历史对照时通过Git读取旧提交。协作流程见 [AGENTS.md](../../AGENTS.md)。

历史版本：[初稿](https://github.com/seamusmore/aria-avatar/blob/706ad76c6f9e1a6e680c6867a10edc0c61efbe21/docs/design/semantic-actions-design.md) · [修订稿](https://github.com/seamusmore/aria-avatar/blob/5aa9d7c1a9ff82ddc4506968b6701dcce063b6e6/docs/design/semantic-actions-design.md)。
