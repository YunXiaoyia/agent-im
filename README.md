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

### 安装与启动

```bash
# 创建 conda 环境（如未创建）
conda create -n agent-im python=3.11 nodejs=20 -y

# 安装依赖
pnpm install

# 数据库迁移与种子
pnpm --filter api prisma migrate dev --name init
pnpm --filter api prisma db seed

# 启动开发服务器（同时启动 API 和 Web）
pnpm dev
```

- API: http://localhost:3001
- Web: http://localhost:5173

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
