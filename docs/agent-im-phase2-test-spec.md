# AgentHub IM Phase 2 测试执行 Spec

> 说明：这是对 `docs/agent-im-test-spec.md` 的增量补强，对应 Phase 2 的 T14-T23。
> 原则：优先自动化测试，缺测试再补测试代码，但不要改产品代码。

## 0. AI 测试规则

1. 每轮只执行一个 TT 任务。
2. 所有测试命令都必须在 conda 环境 `agent-im-test` 下执行。
3. 先读 Phase 2 开发 spec、对应 T 任务完成说明、QA Handoff、提交 diff，再执行对应测试任务。
4. QA Agent 自主决定最终测试命令，不依赖开发 spec 提前写死测试命令。
5. 测试只改测试代码、测试夹具和测试报告，不改产品实现代码。
6. 如果自动化测试不足，QA Agent 必须补充可复现的手工验收步骤、日志、截图路径或报告路径。
7. 测试通过后，必须写入测试报告，并更新本文件状态。
8. 如果对应开发任务没有 QA Handoff，QA Agent 必须基于完成备注、提交 diff、相关文件和现有脚本补出测试依据。
9. 每个 TT 任务必须写独立测试报告到 `/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/<TT编号>.md`，例如 `TT-17.md`。
10. 如果测试发现产品缺陷，QA Agent 只能写失败报告，不得修产品实现代码，也不得把对应 TT 标为通过。

## 1. 任务总览

| 编号 | 测试任务 | 对应开发任务 | 状态 |
|------|----------|--------------|------|
| TT-14 | 双平台 Agent 接入与统一运行时合同 | T14 | `[ ]` |
| TT-15 | 内联产物预览与编辑测试 | T15 | `[ ]` |
| TT-16 | 产物部署与发布状态测试 | T16 | `[ ]` |
| TT-17 | PM 编排、并行调度、降级与冲突测试 | T17 | `[ ]` |
| TT-18 | 上下文平滑切换与传递测试 | T18 | `[ ]` |
| TT-19 | Phase 2 全链路回归测试 | T19 | `[ ]` |
| TT-20 | 默认 PM 主线程与对点 @交流测试 | T20 | `[ ]` |
| TT-21 | PM 工作室群聊与协作记录测试 | T21 | `[ ]` |
| TT-22 | Run Workspace、权限与受控执行测试 | T22 | `[ ]` |
| TT-23 | PM 受控循环、文档与终止条件测试 | T23 | `[ ]` |

## 2. TT-14 双平台 Agent 接入与统一运行时合同

### 核心用例

- 至少两个平台适配器能在 runtime registry 中被识别。
- 两个平台都能通过 thread dispatch 触发 invocation。
- health / capabilities / contract 字段与真实调用链一致。
- fallback 只在显式允许时启用。

### 重点验证

- OpenAI-compatible 与 Anthropic-compatible 不能只剩同一条伪装的分支。
- 追踪字段在请求与 invocation 记录中可见。
- 平台不可用时返回稳定错误。

## 3. TT-15 内联产物预览与编辑

### 核心用例

- Agent 回复中产生网页、文档、代码三类产物引用。
- 会话内可直接预览产物。
- 产物可编辑，编辑后形成新版本。
- 预览态与编辑态保持一致，不覆盖原始消息。

### 重点验证

- 文档产物渲染正确。
- 网页产物预览可访问。
- 代码产物可显示文件树 / diff / 语法高亮中的至少一种。

## 4. TT-16 产物部署与发布状态

### 核心用例

- 对已编辑产物执行部署。
- 部署成功后产生可访问地址或发布标识。
- 部署失败时保留版本与错误。
- 重新部署可重复验证。

### 重点验证

- 部署状态机完整。
- 部署结果会回写到消息、artifact 或 deployment 记录。

## 5. TT-17 PM 编排、并行调度、降级与冲突

### 核心用例

- PM 能拆分任务并并行派发给多个 Agent。
- 单个子任务失败时，其他子任务仍能完成。
- 系统能产出部分成功回流。
- 同一产物的冲突编辑不会被静默覆盖。

### 重点验证

- fan-out/fan-in 可观察。
- 冲突记录或冲突状态可见。
- 降级路径有稳定输出。

## 6. TT-18 上下文平滑切换与传递

### 核心用例

- 父 Agent 的摘要、任务目标、产物引用会传给子 Agent。
- 子 Agent 完成后结果可回流到父上下文。
- 切换 Agent 后无需用户重新陈述完整背景。

### 重点验证

- context bundle / handoff digest 中至少包含摘要、未决事项、关键引用。
- invocation trace 不丢失。

## 7. TT-19 Phase 2 全链路回归

### 核心用例

- 一个完整需求从 PM 拆解、并行派发、产物编辑、部署、回流到最终总结的闭环可复现。
- 成功、失败降级、上下文续接三种路径都能覆盖。

### 重点验证

- 不破坏旧版 T1-T13 的主流程。
- 关键 UI 与 API 入口在同一轮回归中稳定。

## 8. 通用约束

- 不修改产品代码。
- 不调用真实 LLM API 作为默认测试路径。
- 失败时必须写明复现步骤、实际结果、期望结果和关键日志。
- QA Agent 必须先查看 `package.json`、`pnpm-workspace.yaml`、现有测试目录和相关代码，再决定测试命令。
- 测试优先级：相关单测 > 相关集成测试 > E2E/浏览器测试 > typecheck/build > 手工验收报告。
- 涉及权限、并发、状态机、上下文传递、部署、文件执行的任务，必须优先补自动化测试；只有 UI 体验和产品可读性允许使用手工验收兜底。
- 不得因为缺少现成测试命令就直接跳过；应先补测试代码或写出明确的手工验收步骤。
- 独立测试报告必须包含结构化字段，供脚本判断是否切回开发 AI：

```text
RESULT: PASS|FAIL
NEEDS_DEV_FIX: yes|no
TASK: TT-xx
DEV_TASK: Txx
REPORT_PATH: /home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-xx.md
```

- `RESULT: FAIL` 且 `NEEDS_DEV_FIX: yes` 表示需要开发 AI 修产品实现。
- `RESULT: FAIL` 且 `NEEDS_DEV_FIX: no` 只用于测试环境、测试数据、命令不可运行、需求不清等非产品实现问题；必须写明阻塞原因。
- 只有 `RESULT: PASS` 时，QA Agent 才能把对应 TT 任务状态改为 `[x]`。

## 9. 测试通过清单

任务通过打勾规则：

- 每个任务内部子项可以随完成进度逐项从 `[ ]` 改为 `[x]`。
- 每个任务的“通过说明”中的 `状态：[ ]` 是任务总状态，只能在该任务所有子项通过、测试报告写入、QA 自主选择的测试命令完成或手工验收报告完成后改为 `状态：[x]`。
- 如果测试失败，只能记录失败说明，不得修改任务总状态为 `[x]`。

QA 测试决策流程：

1. 读取对应开发任务的完成说明和 QA Handoff。
2. 查看对应 Git commit / diff，确认实际改动范围。
3. 查看受影响 package 的 `package.json` scripts、现有测试文件、测试夹具和 CI 风格。
4. 选择或补充测试命令，并说明为什么这些命令覆盖本任务风险。
5. 运行自动化测试；如果不能自动化覆盖，补充手工验收步骤和证据路径。
6. 写测试报告，记录命令、结果、失败复现、残留风险。
7. 只有测试报告可追踪且关键风险已覆盖时，才能勾选对应 TT 任务。

通过说明最小模板：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-14.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-14：双平台 Agent 接入与统一运行时合同

- [x] 至少两个平台适配器能在 runtime registry 中被识别。
- [x] 两个平台都能通过 thread dispatch 触发 invocation。
- [x] health / capabilities / contract 字段与真实调用链一致。
- [x] fallback 只在显式允许时启用。
- [x] OpenAI-compatible 与 Anthropic-compatible 不能只剩同一条伪装分支。

通过说明：

```text
状态：[x]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-14.md
测试依据：
- 对应开发任务：T14
- QA Handoff 来源：Phase 2 开发 spec T14 完成说明（提交 8b29fc7）
- 查看过的 diff/文件：
  - apps/api/src/services/anthropic-compatible-agent.ts
  - apps/api/src/services/openai-compatible-agent.ts
  - apps/api/src/services/agent-runtime.ts
  - apps/api/src/services/agent-dispatcher.ts
  - apps/api/tests/provider-runtime.test.ts
  - packages/shared/src/types.ts
- 选择的测试命令：
  1. conda run -n agent-im-test pnpm --filter @agent-im/api test provider-runtime.test.ts
  2. conda run -n agent-im-test pnpm typecheck
  3. conda run -n agent-im-test pnpm --filter @agent-im/api test artifacts.test.ts
- 命令覆盖理由：
  - provider-runtime.test.ts 直接覆盖双平台注册、dispatch、health/capabilities/contract、providerSessionId 贯通、fallback 显式允许与 telemetry、错误稳定性。
  - typecheck 验证类型一致性（ChatContext providerSessionId、capabilities protocol、Anthropic 适配器内部类型）。
  - artifacts.test.ts 作为回归保护，确认 T14 未破坏 T15 产物提取与消息回流。
- 手工验收步骤：无需额外手工验收；自动化已全覆盖。
- 残留风险：
  1. Anthropic 流式响应未在单测中覆盖（当前 stream=false），但代码结构已与 OpenAI 对称。
  2. 真实 Anthropic API 未联调，符合默认 MockAgent 规则。
  3. providerSessionId 在 WebSocket 中的透传属于既有 T10/T12 能力，T14 仅增加字段写入。
备注：13/13 provider-runtime 测试通过，typecheck 全通过，artifacts 回归 2/2 通过。
```

### TT-15：内联产物预览与编辑测试

- [ ] Agent 回复中能产生网页、文档、代码三类产物引用。
- [ ] 会话内能直接预览产物。
- [ ] 产物可编辑，编辑后形成新版本。
- [ ] 预览态与编辑态保持一致，不覆盖原始消息。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-16.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-16：产物部署与发布状态测试

- [ ] 对已编辑产物执行部署。
- [ ] 部署成功后产生可访问地址或发布标识。
- [ ] 部署失败时保留版本与错误。
- [ ] 重新部署可重复验证。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-17.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-17：PM 编排、并行调度、降级与冲突测试

- [ ] PM 能拆分任务并并行派发给多个 Agent。
- [ ] 单个子任务失败时，其他子任务仍能完成。
- [ ] 系统能产出部分成功回流。
- [ ] 同一产物的冲突编辑不会被静默覆盖。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-18.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-18：上下文平滑切换与传递测试

- [ ] 父 Agent 的摘要、任务目标、产物引用会传给子 Agent。
- [ ] 子 Agent 完成后结果可回流到父上下文。
- [ ] 切换 Agent 后无需用户重新陈述完整背景。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-19.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-19：Phase 2 全链路回归测试

- [ ] 一个完整需求从 PM 拆解、并行派发、产物编辑、部署、回流到最终总结的闭环可复现。
- [ ] 成功、失败降级、上下文续接三种路径都能覆盖。
- [ ] 不破坏旧版 T1-T13 的主流程。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-20.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-20：默认 PM 主线程与对点 @交流测试

- [ ] 新建任务型会话后，未 `@` 的用户消息默认路由给 PM。
- [ ] 用户无需 `@PM` 即可获得 PM 的需求理解、追问和进度反馈。
- [ ] 用户显式 `@其他智能体` 时触发对点交流，且不会静默改写 PM 主任务状态。
- [ ] PM 主线程默认只展示进展、确认问题、关键里程碑、最终交付物和链接。
- [ ] 主线程存在进入详细工作记录的入口。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-21.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-21：PM 工作室群聊与协作记录测试

- [ ] PM 接收任务后能创建独立工作室群聊或等价 workroom/run thread。
- [ ] PM 能把多个 Agent 拉入工作室并记录任务分派。
- [ ] 用户可以从主线程进入工作室查看详细工作记录。
- [ ] 工作室记录包含任务分派、讨论、草稿、失败、重试、冲突和结论中的关键事件。
- [ ] PM 只把阶段性进展和最终结论回流到主线程，详细协作记录不默认刷屏主线程。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-22.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-22：Run Workspace、权限与受控执行测试

- [ ] 每次 PM 工作流能创建独立 run workspace，并保存中间文件、PM 文档、Agent 输出和最终交付物。
- [ ] workspace 可通过 run id、thread id 或等价索引被 UI/API 找到。
- [ ] Agent 只能在授权 workspace 内创建、修改、读取和执行文件。
- [ ] 受控执行记录命令、退出码、stdout/stderr、超时、失败原因和审计日志。
- [ ] 访问 `.env`、secrets、跨 run 文件夹和未授权路径会被拒绝并产生可审计错误。
- [ ] 文件变化能关联消息、artifact version、子任务或 invocation。

通过说明：

```text
状态：[ ]
报告：/home/yunyi/Desktop/Bytedance_cmp/.ai-loop/phase2-test-reports/TT-23.md
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```

### TT-23：PM 受控循环、文档与终止条件测试

- [ ] PM 执行任务前生成 run brief，包含需求摘要、目标、任务拆解、角色分工、验收标准、风险和终止条件。
- [ ] PM 循环能检查子任务状态、补派任务、合并结果、处理失败、处理冲突和回写进度。
- [ ] PM 循环受 `maxIterations`、最大执行时长、无进展阈值和人工确认闸口约束。
- [ ] 所有必需子任务完成、验收标准通过、关键产物形成并回流时，PM 能正常终止。
- [ ] 必需子任务失败且无可用降级、连续无进展、依赖缺失、权限不足、达到预算/时间/轮次上限时，PM 能失败终止并说明原因。
- [ ] PM 最终报告包含最终产物链接、部署状态、测试结果、未解决风险、失败项或后续建议。

通过说明：

```text
状态：[ ]
报告：
测试依据：
- 对应开发任务：
- QA Handoff 来源：
- 查看过的 diff/文件：
- 选择的测试命令：
- 命令覆盖理由：
- 手工验收步骤：
- 残留风险：
备注：
```
