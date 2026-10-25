# aria-avatar — 测试索引

状态：待配置技术栈和业务用例。

| 用途/覆盖风险 | 脚本位置 | 运行命令 | 环境与前置条件 |
|---|---|---|---|
| 项目业务验证 | 待配置 | 待配置 | 隔离环境、专用测试身份；详见工程资源清单 |
| 语音事件服务只读观测：验证 subscribe 握手、严格首快照校验、退出码与事件时间线 | `scripts/observe-speech-events.py` | `F:\hermes\hermes-agent\venv\Scripts\python.exe scripts\observe-speech-events.py <out.jsonl> [seconds] [url]` | 需 aiohttp（上述 venv 或语音插件 venv）；18794 服务运行；只读订阅。首快照必须含 type/protocol/version(严格整数)/streamId/seq(首帧 0)/activity/playback，playback 为 null 或含 id/status/positionMs/rms。退出码：0=握手通过且窗口完成，3=连接失败，4=握手/首快照无效或非对象 JSON，5=就绪后异常关闭；所有路径写 summary |
| 语音事件观察器离线回归：首快照校验反例、早退状态、main 级分类与 summary | `scripts/test_observe_speech_events.py` | `F:\hermes\hermes-agent\venv\Scripts\python.exe scripts\test_observe_speech_events.py` | 需 aiohttp；不依赖网络与 18794 服务；覆盖缺字段、非法 playback、布尔/浮点/字符串 version、布尔/非零 seq、activity/status 为列表或对象、非对象 JSON、非 JSON 文本、握手前/后关闭、hello 发送/首 receive/就绪后 receive 异常、连接失败与统一 summary（52 例，其中 main 级 20 例，逐例断言 exit 3/4/5、snapshot_seen、events 计数与唯一 summary） |

新增、修改、执行测试前先读本索引及 [用例说明模板](TEST_CASE.md)。必要的可复用脚本存入 scripts；新增或调整脚本同步用途、命令、环境、前置条件与覆盖风险。缺陷修复补对应回归验证，测试规模与变更风险匹配。

本索引随源码纳入 Git，维护可复用用例的执行方法。实际执行的提交 ID、环境、命令、结果和证据记录到项目主目录 reports/tests/，并在报告索引及任务记录交付；分别标记通过、失败、受阻、未验证。项目主目录使用引擎注入的绝对路径。

工作区端口及数据目录由引擎配置并注入当前项目 JSON。测试前按 [工程约定](../docs/engineering/ENGINEERING.md)核对测试身份和环境，测试后记录验证结果、数据归属与风险。
