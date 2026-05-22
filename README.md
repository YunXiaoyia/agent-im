# AgentHub IM

支持人类用户、AI 智能体、多角色协作、@mention、A2A 通信的 IM 网页应用。

## 技术栈

- **前端**: React 18 + TypeScript + Vite + Tailwind CSS + Zustand
- **后端**: Node.js + Fastify + TypeScript + Socket.IO
- **数据库**: SQLite + Prisma
- **测试**: Vitest + Playwright
- **AI**: MockAgent 优先，预留 OpenAI/Anthropic/Google 扩展

## 快速启动

### 环境要求

- conda (Python/Node 管理)
- pnpm

### 开发环境变量

API 在非测试环境下会强制检查这些变量：

- `NODE_ENV=development`
- `JWT_SECRET=...`
- `CORS_ALLOWLIST=http://127.0.0.1:5173`
- `DATABASE_URL=file:/home/yunyi/Desktop/Bytedance_cmp/agent-im/apps/api/prisma/dev.db`

可选：让智能体调用真实模型。

- `OPENAI_API_KEY=...`：provider 选 `openai` 时使用，默认 Base URL 是 `https://api.openai.com/v1`
- `AGENT_PROVIDER_OPENAI_COMPATIBLE_BASE_URL=...` / `AGENT_PROVIDER_OPENAI_COMPATIBLE_API_KEY=...`：provider 选 `openai-compatible`
- `AGENT_PROVIDER_OLLAMA_BASE_URL=http://127.0.0.1:11434/v1`：provider 选 `ollama`，不需要 API key

常用 provider 默认 Base URL：

| Provider | Base URL | API Key 环境变量 |
|----------|----------|------------------|
| `openai` | `https://api.openai.com/v1` | `OPENAI_API_KEY` |
| `deepseek` | `https://api.deepseek.com` | `DEEPSEEK_API_KEY` |
| `qwen` | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY` |
| `qwen-intl` | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY` |
| `qwen-us` | `https://dashscope-us.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY` |
| `qwen-hk` | `https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY` |
| `glm` | `https://open.bigmodel.cn/api/paas/v4` | `ZHIPU_API_KEY` |
| `hunyuan` | `https://api.hunyuan.cloud.tencent.com` | `HUNYUAN_API_KEY` |
| `hunyuan-intl` | `https://hunyuan.ai.intl.tencentcloudapi.com` | `HUNYUAN_API_KEY` |
| `ernie` | `https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop/chat/completions` | `ERNIE_API_KEY` |
| `kimi` | `https://api.kimi.com/coding/v1` | `KIMI_API_KEY` |
| `kimi-bailian-us` | `https://dashscope-us.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY` |
| `moonshot` | `https://api.moonshot.cn/v1` | `MOONSHOT_API_KEY` |

当前真实调用链使用 OpenAI-compatible `/chat/completions` 格式；Anthropic 兼容格式的 URL 暂不接入这个 provider。
Kimi Code 的 OpenAI 兼容 Endpoint 为 `https://api.kimi.com/coding/v1/chat/completions`，默认模型为 `kimi-for-coding`；Anthropic 兼容 Endpoint 为 `https://api.kimi.com/coding/v1/messages`，当前暂不接入。

### 安装与启动

```bash
# 创建 conda 环境（如未创建）
conda create -n agent-im python=3.11 nodejs=20 -y

# 安装依赖
pnpm install

# 数据库迁移与种子
export NODE_ENV=development
export JWT_SECRET=dev-secret
export CORS_ALLOWLIST=http://127.0.0.1:5173
export DATABASE_URL=file:/home/yunyi/Desktop/Bytedance_cmp/agent-im/apps/api/prisma/dev.db

pnpm --filter api prisma migrate dev --name init
pnpm --filter api prisma db seed

# 启动开发服务器（同时启动 API 和 Web）
pnpm dev
```

- API: http://localhost:3001
- Web: http://localhost:5173

### 让智能体真正调用 API

1. 启动 Web 后登录 `alice / password`。
2. 点顶部 `智能体`。
3. 选择一个智能体，例如 `dev`。
4. 把 `Provider` 从 `mock` 改成：
   - `openai`：模型填 `gpt-4o-mini`，在 `.env` 里配置 `OPENAI_API_KEY`
   - `deepseek`：模型填 `deepseek-v4-flash` 或 `deepseek-v4-pro`，在 `.env` 里配置 `DEEPSEEK_API_KEY`
   - `qwen`：模型填 `qwen-plus`，在 `.env` 里配置 `DASHSCOPE_API_KEY`
   - `openai-compatible`：模型和 Base URL 按服务商填写
   - `ollama`：模型填本地模型名，例如 `qwen2.5-coder`，Base URL 用 `http://127.0.0.1:11434/v1`
5. 保存后，新建一个包含该智能体的会话，在消息里 `@dev`，智能体会通过真实 provider 回复。

建议优先用环境变量保存 API key；界面里直接填写也支持，但只适合本地开发。

DeepSeek 兼容说明：OpenAI 格式使用 `https://api.deepseek.com`；Anthropic 格式地址是 `https://api.deepseek.com/anthropic`，当前 AgentHub 的真实 provider 调用链只接 OpenAI-compatible 格式。`deepseek-chat` 与 `deepseek-reasoner` 将于 2026/07/24 弃用，默认推荐使用 `deepseek-v4-flash`。

### 测试

```bash
# 运行所有测试
pnpm test

# 类型检查
pnpm typecheck

# E2E 测试
pnpm test:e2e
```

### 默认用户

| 用户名 | 密码 | 类型 |
|--------|------|------|
| alice | password | 人类 |
| bob | password | 人类 |
| pm | - | 智能体 (PM) |
| architect | - | 智能体 (Architect) |
| dev | - | 智能体 (Dev) |
| qa | - | 智能体 (QA) |
| designer | - | 智能体 (Designer) |

## 项目结构

```
agent-im/
  apps/
    api/          # Fastify 后端
    web/          # React 前端
  packages/
    shared/       # 共享类型和工具
  e2e/            # Playwright E2E 测试
```

## 核心功能

- [x] 用户注册/登录/JWT 鉴权
- [x] 私聊/群聊创建与管理
- [x] 消息收发与历史分页
- [x] WebSocket 实时通信
- [x] @mention 智能体调度
- [x] 智能体流式响应
- [x] A2A 通信（PM 协调多角色）
- [x] 多角色 Skill 系统
- [x] 前端聊天界面（Markdown 渲染、@补全）
