# Bug Event Contract

```json
{
  "eventId": "evt_20260419_0001",
  "occurredAt": "2026-04-19T10:00:00.000Z",
  "source": {
    "platform": "trace-log-platform",
    "env": "prod"
  },
  "bug": {
    "bugId": "bug_abc123",
    "title": "Null reference in order handler",
    "severity": "critical",
    "fingerprint": "Error::cannot read properties...",
    "summary": "3 traces affected",
    "rootCauseHypothesis": "missing null guard",
    "traceIds": ["tr_1", "tr_2"],
    "sampleLogs": [
      {
        "message": "Cannot read properties of undefined (reading 'id')",
        "path": "/api/orders",
        "service": "order-service"
      }
    ]
  },
  "targetRepo": {
    "provider": "gitlab",
    "repoUrl": "https://git.example.com/team/order-service.git",
    "localPath": null,
    "repoName": "order-service",
    "stableBranch": "main",
    "pathHints": ["src/order", "src/api"]
  },
  "delivery": {
    "branchPrefix": "bugfix",
    "pushRemote": "origin",
    "autoPush": true,
    "openPr": false,
    "author": {
      "name": "repair-bot",
      "email": "repair-bot@example.com"
    }
  },
  "qualityGate": {
    "lintCommands": ["npm run lint"],
    "testCommands": ["npm test"],
    "allowSkip": false
  },
  "callback": {
    "endpoint": "https://trace.example.com/v1/repair-tasks/task_xxx",
    "authToken": "optional-token"
  },
  "fixPlan": {
    "operations": []
  }
}
```

## Notes

- `eventId` is idempotency key.
- `repoUrl` and `localPath` are mutually optional but at least one is required.
- If `fixPlan.operations` is empty, agent performs semantic fix based on bug context.
