# Repair Execution Platform (Receiver + Executor)

`B系统`现在拆成两层：

1. `Receiver`（本项目）
- 接收 bug 事件
- 维护仓库配置、凭据配置、执行器池配置
- 路由到目标执行器并生成/下发 skills 执行上下文

2. `Executor`（外部节点）
- OpenClaw 网关实例（其下可调用 Claude Code / Codex）
- 可多机部署、可多实例注册

## Run

```bash
npm start
```

Default address:
- `http://127.0.0.1:8788`

## Architecture

- Event Ingress: `POST /v1/repair-events`
- Config Center:
  - repository profiles
  - credential profiles
  - executor profiles
- Routing:
  - repo match (`repoKey/service/default`)
  - executor match (`executorKey/repoKey/service/tags/default`)
  - same-priority round-robin
- Dispatch:
  - `plan` mode: only generate execution plan
  - `executor_http` mode: push to registered executor endpoint

## Config Model

### 1) Repository Profile

- `repoKey`
- `repoUrl/localPath`
- `stableBranch`
- `match.services[]`
- `credentialRef`
- `delivery`
- `qualityGate`

### 2) Credential Profile

No plaintext secrets in storage, only env references:
- `tokenEnv`
- `usernameEnv/passwordEnv`
- `sshKeyPathEnv`

Runtime returns `envStatus` for diagnostics.

### 3) Executor Profile

- `executorKey`
- `kind` (`openclaw-gateway`, `claude-code-node`, `codex-node` etc.)
- `endpoint`
- `executePath`
- `healthPath`
- `credentialRef`
- `priority`
- `match.repoKeys[]`
- `match.services[]`
- `isDefault`
- `machine.label/region`
- `agents.preferred[]`

## API Overview

- Health:
  - `GET /health`
- Repositories:
  - `GET /v1/config/repositories`
  - `POST /v1/config/repositories`
  - `GET /v1/config/repositories/{repoKey}`
  - `PATCH /v1/config/repositories/{repoKey}`
- Credentials:
  - `GET /v1/config/credentials`
  - `POST /v1/config/credentials`
  - `GET /v1/config/credentials/{credentialKey}`
  - `PATCH /v1/config/credentials/{credentialKey}`
- Executors:
  - `GET /v1/config/executors`
  - `POST /v1/config/executors`
  - `GET /v1/config/executors/{executorKey}`
  - `PATCH /v1/config/executors/{executorKey}`
  - `POST /v1/config/executors/{executorKey}/health-check`
  - `POST /v1/config/executors/{executorKey}/conversation-test`
- Trigger & Jobs:
  - `POST /v1/repair-events`
  - `GET /v1/jobs`
  - `GET /v1/jobs/{jobId}`
  - `POST /v1/jobs/{jobId}/re-dispatch`

## Quick Start

1. Register credential profile

```bash
curl -X POST http://127.0.0.1:8788/v1/config/credentials \
  -H 'content-type: application/json' \
  -d '{
    "credentialKey": "openclaw-auth",
    "type": "token",
    "refs": { "tokenEnv": "OPENCLAW_API_TOKEN" }
  }'
```

2. Register repository profile

```bash
curl -X POST http://127.0.0.1:8788/v1/config/repositories \
  -H 'content-type: application/json' \
  -d '{
    "repoKey": "order-service",
    "provider": "gitlab",
    "repoUrl": "https://git.example.com/team/order-service.git",
    "stableBranch": "main",
    "match": { "services": ["order-service"] },
    "isDefault": true
  }'
```

3. Register executor profile

```bash
curl -X POST http://127.0.0.1:8788/v1/config/executors \
  -H 'content-type: application/json' \
  -d '{
    "executorKey": "openclaw-hz-01",
    "kind": "openclaw-gateway",
    "endpoint": "https://openclaw-hz-01.example.com",
    "executePath": "/v1/execute-repair",
    "healthPath": "/health",
    "chat": {
      "protocol": "openai-chat-completions",
      "path": "/v1/chat/completions",
      "model": "zai/glm-4.7"
    },
    "credentialRef": "openclaw-auth",
    "priority": 200,
    "isDefault": true,
    "match": { "services": ["order-service"] },
    "agents": { "preferred": ["claude-code", "codex"] },
    "machine": { "label": "hz-prod-01", "region": "cn-hz" }
  }'
```

4. Conversation test (recommended after executor setup)

```bash
curl -X POST http://127.0.0.1:8788/v1/config/executors/openclaw-hz-01/conversation-test \
  -H 'content-type: application/json' \
  -d '{
    "prompt": "请回复 OK",
    "chatPath": "/v1/chat/completions",
    "model": "zai/glm-4.7",
    "includeHealthCheck": true
  }'
```

5. Trigger repair event

```bash
curl -X POST http://127.0.0.1:8788/v1/repair-events \
  -H 'content-type: application/json' \
  -d '{
    "eventId": "evt_20260419_1001",
    "bug": {
      "bugId": "bug_123",
      "title": "Null reference in order handler",
      "service": "order-service"
    }
  }'
```

Response `job.executionPlan` contains selected repo + selected executor + skills context.

## Skills Pack

- `skills/repair-workflow-orchestrator`
- `skills/repo-prepare-and-branch`
- `skills/root-cause-analysis-fix`
- `skills/quality-gate-and-delivery`
- `skills/status-sync-callback`

## Protocol Docs

- `protocol/trigger-and-callback-contract.md`
- `protocol/openclaw-execution-template.md`
