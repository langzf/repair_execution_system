# Receiver / Executor Contract

## 1) Receiver Role

Receiver is a control-plane service:
- accept bug events
- resolve target repository
- resolve target executor
- build skills execution context
- dispatch or queue execution

## 2) Trigger API (Log Platform -> Receiver)

`POST /v1/repair-events`

### Minimal Body

```json
{
  "eventId": "evt_20260419_0001",
  "bug": {
    "bugId": "bug_abc123",
    "title": "Null reference in order handler",
    "service": "order-service"
  }
}
```

### Optional Routing Fields

```json
{
  "repoKey": "order-service",
  "executorKey": "openclaw-hz-01",
  "targetRepo": {
    "repoKey": "order-service",
    "stableBranch": "main"
  },
  "executor": {
    "executorKey": "openclaw-hz-01",
    "endpoint": "https://openclaw-hz-01.example.com"
  }
}
```

## 3) Receiver Response

```json
{
  "ok": true,
  "eventId": "evt_20260419_0001",
  "jobId": "job_xxx",
  "status": "accepted",
  "job": {
    "status": "planned|dispatched|completed",
    "resolvedConfig": {
      "repository": { "repoKey": "order-service" },
      "executor": { "executorKey": "openclaw-hz-01" },
      "routing": { "selectedExecutor": "openclaw-hz-01" }
    },
    "executionPlan": {
      "skillSequence": [
        "repair-workflow-orchestrator",
        "repo-prepare-and-branch",
        "root-cause-analysis-fix",
        "quality-gate-and-delivery",
        "status-sync-callback"
      ]
    }
  }
}
```

## 4) Executor Registration

- `POST /v1/config/executors`
- `POST /v1/config/executors/{executorKey}/health-check`
- `POST /v1/config/executors/{executorKey}/conversation-test`

Executor profile example:

```json
{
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
  "match": {
    "services": ["order-service"],
    "repoKeys": ["order-service"]
  },
  "agents": {
    "preferred": ["claude-code", "codex"]
  },
  "machine": {
    "label": "hz-prod-01",
    "region": "cn-hz"
  }
}
```

Conversation test payload example:

```json
{
  "prompt": "请回复 OK",
  "chatPath": "/v1/chat/completions",
  "model": "zai/glm-4.7",
  "includeHealthCheck": true,
  "temperature": 0.1,
  "maxTokens": 256,
  "timeoutMs": 20000
}
```

## 5) Dispatch Modes

- `plan`: generate plan only
- `executor_http`: receiver directly POST to selected executor endpoint
- `mock_success`: local mock path for test

## 6) Job APIs

- `GET /v1/jobs`
- `GET /v1/jobs/{jobId}`
- `POST /v1/jobs/{jobId}/re-dispatch`

## 7) Idempotency

- deduplicate by `eventId`
- repeated event returns the same `jobId`
