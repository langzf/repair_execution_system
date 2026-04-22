import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ConfigStore } from "../src/core/config-store.js";

test("resolveForEvent should merge repository profile and credential refs", async () => {
  const filePath = path.join(os.tmpdir(), `repair-config-${Date.now()}.json`);
  const store = new ConfigStore(filePath);
  await store.init();

  await store.upsertCredential({
    credentialKey: "gitlab-bot",
    refs: { tokenEnv: "GITLAB_TOKEN" },
  });

  await store.upsertRepository({
    repoKey: "order-service",
    provider: "gitlab",
    repoUrl: "https://git.example.com/team/order-service.git",
    stableBranch: "main",
    credentialRef: "gitlab-bot",
    match: { services: ["order-service"] },
    qualityGate: { testCommands: ["npm test"] },
    delivery: { branchPrefix: "bugfix" },
    isDefault: true,
  });

  await store.upsertExecutor({
    executorKey: "openclaw-shanghai",
    kind: "openclaw-gateway",
    endpoint: "https://openclaw-sh.example.com",
    credentialRef: "gitlab-bot",
    match: { services: ["order-service"] },
    isDefault: true,
    priority: 200,
  });

  const resolved = store.resolveForEvent({
    eventId: "evt_1",
    bug: { bugId: "bug_1", title: "xx", service: "order-service" },
    qualityGate: { lintCommands: ["npm run lint"] },
  });

  assert.equal(resolved.repository.repoKey, "order-service");
  assert.equal(resolved.delivery.branchPrefix, "bugfix");
  assert.deepEqual(resolved.qualityGate.testCommands, ["npm test"]);
  assert.deepEqual(resolved.qualityGate.lintCommands, ["npm run lint"]);
  assert.equal(resolved.repositoryCredential.credentialKey, "gitlab-bot");
  assert.equal(resolved.executor.executorKey, "openclaw-shanghai");
  assert.equal(resolved.executor.kind, "openclaw-gateway");
  assert.equal(resolved.executor.credential.credentialKey, "gitlab-bot");
  assert.equal(resolved.matchedBy, "service:order-service");
});
