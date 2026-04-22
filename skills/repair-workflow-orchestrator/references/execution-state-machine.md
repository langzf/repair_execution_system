# Execution State Machine

## Internal States

1. `received`
2. `deduplicated`
3. `repo_prepared`
4. `analysis_done`
5. `fix_applied`
6. `quality_gate_passed`
7. `committed`
8. `pushed` (optional)
9. `succeeded`
10. `failed`

## Mapping to Trace Task Status

- `received|deduplicated` -> `in_progress`
- `repo_prepared|analysis_done|fix_applied` -> `in_progress`
- `quality_gate_passed|committed|pushed` -> `deployed`
- `succeeded` -> `verified`
- `failed` -> `failed`

## Failure Policy

- Any hard failure moves to `failed` and reports diagnostics.
- No auto retry for same `eventId` unless explicit retry API is called.
