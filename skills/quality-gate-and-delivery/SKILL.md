---
name: quality-gate-and-delivery
description: Run lint/test quality gates, commit repair changes on bugfix branch, and optionally push/open PR under delivery policy.
---

# Quality Gate And Delivery

Use this skill after code fix is applied.

## Inputs

- Changed files list
- `qualityGate.lintCommands[]`
- `qualityGate.testCommands[]`
- `delivery` policy (`author`, `autoPush`, `pushRemote`, `openPr`)

## Steps

1. Run lint commands in order.
2. Run test commands in order.
3. If any command fails, stop and return failed diagnostics.
4. Stage only changed files.
5. Commit with message:
   - `fix(bug): <bugId> <short-summary>`
6. If `autoPush=true`, push bugfix branch.
7. If `openPr=true`, create PR using repo provider CLI/API.

## Guardrails

- No push to stable branch.
- No force push.
- No commit if quality gate fails.

## Output JSON

```json
{
  "verification": {
    "lint": "pass",
    "test": "pass"
  },
  "commitSha": "abc123",
  "pushed": true,
  "prUrl": null
}
```
