# Tools Mapping

## 目的

该目录用于记录当前 Mock Skill handlers 与未来真实工具之间的映射关系，避免 `skills/tools/` 以空目录交付。

## 当前 Mock Skill handlers

| Skill | 当前处理方式 | 未来目标工具 |
| --- | --- | --- |
| `task_assign` | 返回模拟任务分配文本 | 工单系统、任务编排器 |
| `progress_track` | 返回模拟进度跟踪文本 | 项目看板、状态同步服务 |
| `coordination` | 返回模拟协调说明 | 通知中心、协作机器人 |
| `design_review` | 返回模拟架构评审结果 | 架构评审规则引擎 |
| `tech_decision` | 返回模拟技术选型建议 | 技术知识库、决策模板库 |
| `api_design` | 返回模拟接口设计建议 | OpenAPI 生成器 |
| `db_schema_design` | 返回模拟数据建模建议 | 数据库建模工具 |
| `code_gen` | 返回模拟代码生成结果 | 代码生成器、受控 LLM 适配器 |
| `code_review` | 返回模拟代码审查结论 | 静态扫描、审查工作流 |
| `debug` | 返回模拟排障建议 | 日志分析与诊断工具 |
| `refactor` | 返回模拟重构建议 | 代码修改助手 |
| `test_case_gen` | 返回模拟测试用例建议 | 用例生成器 |
| `bug_report` | 返回模拟缺陷报告 | 缺陷管理平台 |
| `coverage_check` | 返回模拟覆盖率结论 | 测试覆盖率采集工具 |
| `automation_test` | 返回模拟自动化测试建议 | CI 测试执行器 |
| `ui_design` | 返回模拟界面设计建议 | 设计稿生成工具 |
| `prototype_gen` | 返回模拟原型说明 | 原型设计平台 |
| `visual_review` | 返回模拟视觉评审结果 | 视觉比对工具 |
| `design_system` | 返回模拟设计系统建议 | 设计系统资产库 |

## 约束

- 当前仓库默认运行在 Mock 模式，不调用真实 LLM API。
- 新增真实工具接入时，需要保持 Skill 名称稳定，避免破坏现有注册和权限校验。
- 如果某个 Skill 尚无真实工具，对应条目仍需保留映射说明和待补计划。
