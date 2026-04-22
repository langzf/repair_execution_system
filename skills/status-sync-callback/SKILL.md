---
name: status-sync-callback
description: Sync execution status and evidence back to log platform repair task endpoint throughout workflow lifecycle.
---

# Status Sync Callback

Use this skill at workflow milestones and completion.

## Inputs

- `callback.endpoint`
- `callback.authToken` (optional)
- internal execution state
- execution evidence (`branch`, `commitSha`, `changedFiles`, `error`)

## State Mapping

- running milestones -> `in_progress`
- delivered/committed -> `deployed`
- success -> `verified`
- failure -> `failed`

## Payload Example

```json
{
  "status": "deployed",
  "note": "Branch bugfix/bug_abc123 committed abc123",
  "meta": {
    "branch": "bugfix/bug_abc123",
    "commitSha": "abc123",
    "changedFiles": ["src/order/handler.ts"]
  }
}
```

## Guardrails

- Do not leak secrets in note/meta.
- Ensure idempotent updates for repeated callbacks.
