---
name: repair-workflow-orchestrator
description: Orchestrate end-to-end bug repair workflow when a bug event arrives from log platform; coordinates repo preparation, root-cause fix, quality gates, git delivery, and callback status updates.
---

# Repair Workflow Orchestrator

Use this skill when a bug/exception event needs autonomous code repair via an agent runtime.

## Inputs

Required:
- Bug event payload (see `references/bug-event-contract.md`)
- Target repo metadata (`repoUrl` or `localPath`, `stableBranch`)
- Delivery policy (`branchPrefix`, `autoPush`, `openPr`)

Optional:
- `fixPlan` deterministic file operations
- `testCommands` / `lintCommands`

## Execution Order

1. Validate payload and idempotency (`eventId`).
2. Invoke `repo-prepare-and-branch`.
3. Invoke `root-cause-analysis-fix`.
4. Invoke `quality-gate-and-delivery`.
5. Invoke `status-sync-callback`.

## State Machine

Follow `references/execution-state-machine.md` exactly.

## Guardrails

- Never commit directly to stable branch.
- Never run destructive git commands (`reset --hard`, `push --force`) unless explicitly allowed.
- Keep change scope bound to bug fingerprint and impacted files.
- If tests fail, stop and report `failed` with diagnostics.

## Output

Return structured result:

```json
{
  "eventId": "evt_xxx",
  "status": "succeeded|failed",
  "branch": "bugfix/xxx",
  "commitSha": "abc123",
  "changedFiles": ["src/a.ts"],
  "verification": {
    "lint": "pass|skip|fail",
    "test": "pass|skip|fail"
  },
  "summary": "what was fixed"
}
```

## References

- `references/bug-event-contract.md`
- `references/execution-state-machine.md`
- `references/orchestrator-prompt-template.md`
