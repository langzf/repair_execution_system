import os from "node:os";
import path from "node:path";

import { startServer } from "../src/server.js";

async function run() {
  const baseDir = path.join(os.tmpdir(), `repair-trigger-smoke-${Date.now()}`);
  const configFilePath = path.join(baseDir, "config.json");
  const jobFilePath = path.join(baseDir, "jobs.json");

  const instance = await startServer({
    port: 0,
    configFilePath,
    jobFilePath,
    dispatchMode: "plan",
  });

  const baseUrl = `http://127.0.0.1:${instance.port}`;

  try {
    await fetch(`${baseUrl}/v1/config/credentials`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        credentialKey: "gitlab-bot",
        type: "token",
        refs: { tokenEnv: "GITLAB_TOKEN" },
      }),
    });

    await fetch(`${baseUrl}/v1/config/repositories`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        repoKey: "order-service",
        provider: "gitlab",
        repoUrl: "https://git.example.com/team/order-service.git",
        stableBranch: "main",
        credentialRef: "gitlab-bot",
        match: { services: ["order-service"] },
        isDefault: true,
      }),
    });

    await fetch(`${baseUrl}/v1/config/executors`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        executorKey: "openclaw-main",
        kind: "openclaw-gateway",
        endpoint: "https://openclaw.example.com",
        isDefault: true,
      }),
    });

    const res = await fetch(`${baseUrl}/v1/repair-events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        eventId: `evt_smoke_${Date.now()}`,
        bug: {
          bugId: "bug_smoke_1",
          title: "Null reference in order handler",
          service: "order-service",
          sampleLogs: [
            {
              message: "Cannot read properties of undefined (reading 'id')",
              path: "/api/orders",
              service: "order-service",
            },
          ],
        },
      }),
    });

    const data = await res.json();
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ ok: data.ok, status: data.job?.status, jobId: data.jobId }, null, 2));
  } finally {
    await instance.close();
  }
}

run().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exitCode = 1;
});
