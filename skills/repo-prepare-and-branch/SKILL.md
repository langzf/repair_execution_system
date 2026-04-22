---
name: repo-prepare-and-branch
description: Prepare target git repository for repair by syncing stable branch and creating an isolated bugfix branch from it.
---

# Repo Prepare And Branch

Use this skill after bug event validation and before any code changes.

## Inputs

- `targetRepo.repoUrl` or `targetRepo.localPath`
- `targetRepo.stableBranch` (default `main`)
- `delivery.branchPrefix` (default `bugfix`)
- `bug.bugId` or `eventId`

## Steps

1. Ensure local repo exists (clone if needed).
2. `git fetch --all --prune`.
3. Checkout stable branch and fast-forward pull.
4. Create branch: `{branchPrefix}/{bugId-or-eventId}` from stable branch.
5. Return repo path, branch name, stable base commit.

## Guardrails

- No direct commit on stable branch.
- Use `pull --ff-only`.
- If local dirty changes exist, fail fast and report.

## Output JSON

```json
{
  "repoPath": "/workspaces/repositories/order-service",
  "stableBranch": "main",
  "stableHead": "abc123",
  "workBranch": "bugfix/bug_abc123"
}
```
