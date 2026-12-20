# 语义动作：Agent 判断、Avatar 执行

2026-10-25：方向已更正。当前为 D1 设计候选，未实现、未冻结；首版仅 chained。

用户语音经 STT 进入 Agent，LLM 结合上下文输出受约束的动作或表情调用；桥接层校验身份与轮次，Avatar 只执行白名单动作。Avatar 不解析原文、不用关键词或正则猜意图，模型不能直接写 Live2D 参数。

- [接入设计与验证计划](design/agent-action-design.md)：工具/标记路径比较、真实接入门槛、上下文例子、仲裁与恢复。
- [agent-action-v1 契约 D1](engineering/agent-action-event.md)：工具schema、认证绑定、动作信封、回执、去重、取消、TTL和重连。
- [已实现的语音事件](speech-events.md)：原音频状态通道。
- [项目协作约定](../AGENTS.md)：执行、审查和交付流程。

暂定优先插件原生工具；实际注册库的隔离调用已验证，真实 Agent 调用与语音提交对应 Agent 轮次仍待验证。候选为同18794新增 /actions 路径，不把动作直接发给当前旧服务。缺接入证明时保持关闭，不以schema或mock当真实接入通过。

六手势：wave/nod/shake/tilt/shy/bow；五表情：apology/deny/approve/happy/question。LLM明示意图；执行优先级为点击>指令手势>表情>状态；打断的一次性动作不续播，结束恢复最新状态，口型与parts按设计隔离。

原 text-v1 与本地规则候选 5aa9d7c 的核心方向已被替代，不冻结。历史仍保存在 Git；旧文档入口只作追溯，不能指导当前实现。研究报告位于 reports/research/req-2-agent-action/REPORT.md。

本轮只做接入调研、隔离实验与设计，不改核心/语音代码、不安装插件、不启停服务。新稿须独立审查，并由负责人汇总准确版本供用户确认。真实调用证据不足时仍不可冻结；req#2 的实现和端到端验收须由后续任务承接。阶段 A 仍未通过，B–D 不放行；本设计不依赖 /control 实现。

历史版本：[初稿](https://github.com/seamusmore/aria-avatar/blob/706ad76c6f9e1a6e680c6867a10edc0c61efbe21/docs/semantic-actions-plan.md) · [修订稿](https://github.com/seamusmore/aria-avatar/blob/5aa9d7c1a9ff82ddc4506968b6701dcce063b6e6/docs/semantic-actions-plan.md)。
