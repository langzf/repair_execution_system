---
name: root-cause-analysis-fix
description: Analyze bug fingerprint and logs, locate root cause in code, and apply minimal deterministic fix with bounded scope.
---

# Root Cause Analysis Fix

Use this skill after branch preparation.

## Inputs

- Bug context (`title`, `fingerprint`, `summary`, `rootCauseHypothesis`, `sampleLogs`)
- Path hints (`targetRepo.pathHints`)
- Optional deterministic `fixPlan.operations`

## Steps

1. Reconstruct failing code path from logs + fingerprint.
2. Locate candidate files with path hints and search.
3. Prefer minimal fix:
   - null/undefined guard
   - boundary check
   - defensive default
   - error handling normalization
4. If `fixPlan.operations` exists, execute it first; fallback to semantic edit if needed.
5. Produce fix summary and changed file list.

## Guardrails

- Minimize touched files.
- Do not refactor unrelated modules.
- Keep backward compatibility unless bug requires API change.

## Output JSON

```json
{
  "changedFiles": ["src/order/handler.ts"],
  "fixSummary": "Added null guard for order object before id access",
  "riskNotes": ["Low risk, branch-local change"]
}
```
