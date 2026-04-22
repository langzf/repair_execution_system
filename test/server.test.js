import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { startServer } from "../src/server.js";

function createMockExecutor() {
  const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/healthz") {
      res.statusCode = 200;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, executor: "mock-openclaw" }));
      return;
    }
    if (req.method === "POST" && req.url === "/v1/chat/completions") {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      const userMsg = body?.messages?.[0]?.content || "unknown";
      res.statusCode = 200;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          id: "chatcmpl_mock_1",
          model: body.model || "mock-model",
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: `OK: ${userMsg}`,
              },
            },
          ],
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end("not found");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        port: server.address().port,
        close: () =>
          new Promise((done, reject) =>
            server.close((error) => {
              if (error) {
                reject(error);
                return;
              }
              done();
            }),
          ),
      });
    });
  });
}

test("receiver should accept event, resolve executor, create plan, and deduplicate by eventId", async () => {
  const baseDir = path.join(os.tmpdir(), `repair-server-${Date.now()}`);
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
    await fetch(`${baseUrl}/v1/config/repositories`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        repoKey: "default-repo",
        provider: "gitlab",
        repoUrl: "https://git.example.com/team/default-repo.git",
        stableBranch: "main",
        isDefault: true,
      }),
    });

    await fetch(`${baseUrl}/v1/config/executors`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        executorKey: "openclaw-a",
        kind: "openclaw-gateway",
        endpoint: "https://openclaw-a.example.com",
        isDefault: true,
        priority: 200,
      }),
    });

    const eventId = `evt_${Date.now()}`;
    const payload = {
      eventId,
      bug: {
        bugId: "bug_1",
        title: "fix null",
      },
    };

    const firstRes = await fetch(`${baseUrl}/v1/repair-events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    assert.equal(firstRes.status, 202);
    const firstData = await firstRes.json();
    assert.equal(firstData.ok, true);
    assert.equal(firstData.job.status, "planned");
    assert.equal(
      firstData.job.executionPlan.agentInput.execution.executor.executorKey,
      "openclaw-a",
    );

    const secondRes = await fetch(`${baseUrl}/v1/repair-events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    assert.equal(secondRes.status, 200);
    const secondData = await secondRes.json();
    assert.equal(secondData.deduplicated, true);
    assert.equal(secondData.job.id, firstData.job.id);
  } finally {
    await instance.close();
  }
});

test("receiver should run executor conversation test endpoint", async () => {
  const mock = await createMockExecutor();
  const baseDir = path.join(os.tmpdir(), `repair-server-chat-${Date.now()}`);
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
    await fetch(`${baseUrl}/v1/config/executors`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        executorKey: "openclaw-chat",
        kind: "openclaw-gateway",
        endpoint: `http://127.0.0.1:${mock.port}`,
        healthPath: "/healthz",
        chat: {
          path: "/v1/chat/completions",
          model: "mock-openclaw-model",
        },
        isDefault: true,
      }),
    });

    const res = await fetch(`${baseUrl}/v1/config/executors/openclaw-chat/conversation-test`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "ping",
      }),
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.conversation.statusCode, 200);
    assert.match(body.conversation.replyText, /OK:/);
    assert.equal(body.request.chatPath, "/v1/chat/completions");
  } finally {
    await instance.close();
    await mock.close();
  }
});

test("receiver should run executor health check endpoint", async () => {
  const mock = await createMockExecutor();
  const baseDir = path.join(os.tmpdir(), `repair-server-health-${Date.now()}`);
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
    await fetch(`${baseUrl}/v1/config/executors`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        executorKey: "openclaw-health",
        kind: "openclaw-gateway",
        endpoint: `http://127.0.0.1:${mock.port}`,
        healthPath: "/healthz",
        isDefault: true,
      }),
    });

    const res = await fetch(`${baseUrl}/v1/config/executors/openclaw-health/health-check`, {
      method: "POST",
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.health.statusCode, 200);
    assert.equal(body.health.body.executor, "mock-openclaw");
  } finally {
    await instance.close();
    await mock.close();
  }
});
