# OpenClaw Execution Template

Use one orchestrator prompt per event, with explicit skill order.

System prompt seed:

1. Activate skill `repair-workflow-orchestrator`.
2. Follow execution order inside orchestrator skill.
3. Activate sub-skills when required:
   - `repo-prepare-and-branch`
   - `root-cause-analysis-fix`
   - `quality-gate-and-delivery`
   - `status-sync-callback`

User payload:

```json
{
  "event": {"...": "see bug event contract"}
}
```

Expected final output:
- Strict JSON with `status`, `branch`, `commitSha`, `changedFiles`, `verification`, `summary`, `error`.
