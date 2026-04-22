import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";

import { ConfigStore } from "./core/config-store.js";
import { JobStore } from "./core/job-store.js";
import {
  checkExecutorHealth,
  dispatchToAgent,
  redactExecutionPlan,
  testExecutorConversation,
} from "./core/agent-dispatcher.js";
import { validateRepairEvent } from "./core/validation.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "..", "public");

const MAX_BODY_BYTES = 1024 * 1024;
const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function asInt(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function sendBuffer(res, statusCode, contentType, data) {
  res.statusCode = statusCode;
  res.setHeader("content-type", contentType);
  res.end(data);
}

async function maybeServeStatic(pathname, res) {
  const requestPath = pathname === "/" ? "/index.html" : pathname;
  const normalized = path
    .normalize(requestPath)
    .replace(/^(\.\.[/\\])+/, "")
    .replace(/^[/\\]+/, "");
  const filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    return false;
  }

  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) {
      return false;
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = CONTENT_TYPES[ext] || "application/octet-stream";
    const data = await fs.readFile(filePath);
    sendBuffer(res, 200, type, data);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error("Payload too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON payload");
    error.statusCode = 400;
    throw error;
  }
}

function routeParam(pathname, prefix) {
  if (!pathname.startsWith(prefix)) {
    return null;
  }
  const value = pathname.slice(prefix.length);
  if (!value || value.includes("/")) {
    return null;
  }
  return decodeURIComponent(value);
}

function routeParamWithSuffix(pathname, prefix, suffix) {
  if (!pathname.startsWith(prefix) || !pathname.endsWith(suffix)) {
    return null;
  }
  const middle = pathname.slice(prefix.length, pathname.length - suffix.length);
  if (!middle || middle.includes("/")) {
    return null;
  }
  return decodeURIComponent(middle);
}

function toNumber(value, fallback) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function parseConversationTestBody(body) {
  return {
    prompt:
      typeof body.prompt === "string" && body.prompt.trim()
        ? body.prompt.trim()
        : "请返回 OK，并用一句话说明你已准备好执行代码修复任务。",
    model: typeof body.model === "string" && body.model.trim() ? body.model.trim() : null,
    chatPath: typeof body.chatPath === "string" && body.chatPath.trim() ? body.chatPath.trim() : null,
    temperature: toNumber(body.temperature, 0.1),
    maxTokens: Math.max(1, Math.trunc(toNumber(body.maxTokens, 256))),
    timeoutMs: Math.max(1000, Math.trunc(toNumber(body.timeoutMs, 20000))),
    includeHealthCheck: body.includeHealthCheck !== false,
  };
}

export async function startServer({
  port = asInt(process.env.PORT, 8788),
  host = process.env.HOST || "127.0.0.1",
  configFilePath = process.env.CONFIG_DATA_FILE || path.join(__dirname, "..", "data", "config-store.json"),
  jobFilePath = process.env.JOB_DATA_FILE || path.join(__dirname, "..", "data", "job-store.json"),
  skillsRoot = path.join(__dirname, "..", "skills"),
  provider = process.env.AGENT_PROVIDER || "openclaw",
  dispatchMode = process.env.AGENT_DISPATCH_MODE || "plan",
} = {}) {
  const configStore = new ConfigStore(configFilePath);
  const jobStore = new JobStore(jobFilePath);
  await Promise.all([configStore.init(), jobStore.init()]);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://local");
    const { pathname, searchParams } = url;

    try {
      if (req.method === "GET" && pathname === "/v1/info") {
        return sendJson(res, 200, {
          ok: true,
          service: "repair-receiver",
          message: "Receiver service is running",
          endpoints: {
            health: "/health",
            repositories: "/v1/config/repositories",
            credentials: "/v1/config/credentials",
            executors: "/v1/config/executors",
            executorConversationTest: "/v1/config/executors/{executorKey}/conversation-test",
            trigger: "/v1/repair-events",
            jobs: "/v1/jobs",
          },
        });
      }

      if (req.method === "GET") {
        const served = await maybeServeStatic(pathname, res);
        if (served) {
          return;
        }
      }

      if (req.method === "GET" && pathname === "/health") {
        return sendJson(res, 200, {
          ok: true,
          service: "repair-receiver",
          now: new Date().toISOString(),
          stats: {
            repositories: configStore.listRepositories().length,
            credentials: configStore.listCredentials().length,
            executors: configStore.listExecutors().length,
            jobs: jobStore.listJobs().length,
          },
        });
      }

      if (req.method === "GET" && pathname === "/v1/config/repositories") {
        const repositories = configStore.listRepositories();
        return sendJson(res, 200, { ok: true, count: repositories.length, repositories });
      }

      if (req.method === "POST" && pathname === "/v1/config/repositories") {
        const body = await readJsonBody(req);
        const repository = await configStore.upsertRepository(body);
        return sendJson(res, 200, { ok: true, repository });
      }

      if (req.method === "GET" && pathname.startsWith("/v1/config/repositories/")) {
        const repoKey = routeParam(pathname, "/v1/config/repositories/");
        const repository = repoKey ? configStore.getRepository(repoKey) : null;
        if (!repository) {
          return sendJson(res, 404, { ok: false, error: "Repository profile not found" });
        }
        return sendJson(res, 200, { ok: true, repository });
      }

      if (req.method === "PATCH" && pathname.startsWith("/v1/config/repositories/")) {
        const repoKey = routeParam(pathname, "/v1/config/repositories/");
        if (!repoKey) {
          return sendJson(res, 400, { ok: false, error: "Invalid repo key" });
        }
        const existing = configStore.getRepository(repoKey);
        if (!existing) {
          return sendJson(res, 404, { ok: false, error: "Repository profile not found" });
        }
        const body = await readJsonBody(req);
        const repository = await configStore.upsertRepository({ ...existing, ...body, repoKey });
        return sendJson(res, 200, { ok: true, repository });
      }

      if (req.method === "GET" && pathname === "/v1/config/credentials") {
        const credentials = configStore.listCredentials();
        return sendJson(res, 200, { ok: true, count: credentials.length, credentials });
      }

      if (req.method === "POST" && pathname === "/v1/config/credentials") {
        const body = await readJsonBody(req);
        const credential = await configStore.upsertCredential(body);
        return sendJson(res, 200, { ok: true, credential });
      }

      if (req.method === "GET" && pathname.startsWith("/v1/config/credentials/")) {
        const credentialKey = routeParam(pathname, "/v1/config/credentials/");
        const credential = credentialKey ? configStore.getCredential(credentialKey) : null;
        if (!credential) {
          return sendJson(res, 404, { ok: false, error: "Credential profile not found" });
        }
        return sendJson(res, 200, { ok: true, credential });
      }

      if (req.method === "PATCH" && pathname.startsWith("/v1/config/credentials/")) {
        const credentialKey = routeParam(pathname, "/v1/config/credentials/");
        if (!credentialKey) {
          return sendJson(res, 400, { ok: false, error: "Invalid credential key" });
        }
        const existing = configStore.getCredential(credentialKey);
        if (!existing) {
          return sendJson(res, 404, { ok: false, error: "Credential profile not found" });
        }
        const body = await readJsonBody(req);
        const credential = await configStore.upsertCredential({ ...existing, ...body, credentialKey });
        return sendJson(res, 200, { ok: true, credential });
      }

      if (req.method === "GET" && pathname === "/v1/config/executors") {
        const executors = configStore.listExecutors();
        return sendJson(res, 200, { ok: true, count: executors.length, executors });
      }

      if (req.method === "POST" && pathname === "/v1/config/executors") {
        const body = await readJsonBody(req);
        const executor = await configStore.upsertExecutor(body);
        return sendJson(res, 200, { ok: true, executor });
      }

      if (req.method === "GET" && pathname.startsWith("/v1/config/executors/")) {
        const executorKey = routeParam(pathname, "/v1/config/executors/");
        const executor = executorKey ? configStore.getExecutor(executorKey) : null;
        if (!executor) {
          return sendJson(res, 404, { ok: false, error: "Executor profile not found" });
        }
        return sendJson(res, 200, { ok: true, executor });
      }

      if (req.method === "PATCH" && pathname.startsWith("/v1/config/executors/")) {
        const executorKey = routeParam(pathname, "/v1/config/executors/");
        if (!executorKey) {
          return sendJson(res, 400, { ok: false, error: "Invalid executor key" });
        }
        const existing = configStore.getExecutor(executorKey);
        if (!existing) {
          return sendJson(res, 404, { ok: false, error: "Executor profile not found" });
        }
        const body = await readJsonBody(req);
        const executor = await configStore.upsertExecutor({ ...existing, ...body, executorKey });
        return sendJson(res, 200, { ok: true, executor });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/v1/config/executors/") &&
        pathname.endsWith("/health-check")
      ) {
        const executorKey = routeParamWithSuffix(pathname, "/v1/config/executors/", "/health-check");
        if (!executorKey) {
          return sendJson(res, 400, { ok: false, error: "Invalid executor key" });
        }
        const executor = configStore.getExecutor(executorKey);
        if (!executor) {
          return sendJson(res, 404, { ok: false, error: "Executor profile not found" });
        }
        const credential = executor.credentialRef ? configStore.getCredential(executor.credentialRef) : null;
        const runtimeExecutor = {
          ...executor,
          credential: credential
            ? {
                credentialKey: credential.credentialKey,
                refs: credential.refs,
              }
            : null,
        };

        const health = await checkExecutorHealth(runtimeExecutor);
        return sendJson(res, health.ok ? 200 : 502, {
          ok: health.ok,
          executorKey,
          health,
        });
      }

      if (
        req.method === "POST" &&
        pathname.startsWith("/v1/config/executors/") &&
        pathname.endsWith("/conversation-test")
      ) {
        const executorKey = routeParamWithSuffix(pathname, "/v1/config/executors/", "/conversation-test");
        if (!executorKey) {
          return sendJson(res, 400, { ok: false, error: "Invalid executor key" });
        }
        const executor = configStore.getExecutor(executorKey);
        if (!executor) {
          return sendJson(res, 404, { ok: false, error: "Executor profile not found" });
        }

        const credential = executor.credentialRef ? configStore.getCredential(executor.credentialRef) : null;
        const runtimeExecutor = {
          ...executor,
          credential: credential
            ? {
                credentialKey: credential.credentialKey,
                refs: credential.refs,
              }
            : null,
        };
        const body = await readJsonBody(req);
        const testInput = parseConversationTestBody(body);

        const health = testInput.includeHealthCheck ? await checkExecutorHealth(runtimeExecutor) : null;
        const conversation = await testExecutorConversation(runtimeExecutor, testInput);
        const ok = conversation.ok && (!health || health.ok);

        return sendJson(res, ok ? 200 : 502, {
          ok,
          executorKey,
          health,
          conversation,
          credential: runtimeExecutor.credential
            ? {
                credentialKey: runtimeExecutor.credential.credentialKey,
                envStatus: runtimeExecutor.credential.envStatus,
              }
            : null,
          request: {
            prompt: testInput.prompt,
            model: testInput.model || runtimeExecutor.chat?.model || null,
            chatPath: testInput.chatPath || runtimeExecutor.chat?.path || "/v1/chat/completions",
            temperature: testInput.temperature,
            maxTokens: testInput.maxTokens,
            timeoutMs: testInput.timeoutMs,
            includeHealthCheck: testInput.includeHealthCheck,
          },
        });
      }

      if (req.method === "POST" && pathname === "/v1/repair-events") {
        const body = await readJsonBody(req);
        validateRepairEvent(body);

        const eventId = body.eventId;
        const resolvedConfig = configStore.resolveForEvent(body);
        const created = await jobStore.createOrGet({
          eventId,
          eventPayload: body,
          resolvedConfig,
        });

        if (created.deduplicated) {
          return sendJson(res, 200, {
            ok: true,
            deduplicated: true,
            eventId,
            jobId: created.job.id,
            job: created.job,
          });
        }

        try {
          const plan = await dispatchToAgent({
            event: body,
            resolvedConfig,
            skillsRoot,
            provider,
            mode: body.dispatchMode || dispatchMode,
          });

          const statusMap = {
            planned: "planned",
            dispatched: "dispatched",
            completed: "completed",
          };

          const status = statusMap[plan.dispatchStatus] || "planned";
          const job = await jobStore.updateJob(created.job.id, {
            status,
            executionPlan: redactExecutionPlan(plan),
            result: plan.result || null,
            error: null,
          });

          return sendJson(res, 202, {
            ok: true,
            eventId,
            jobId: job.id,
            status: "accepted",
            job,
          });
        } catch (error) {
          const failed = await jobStore.updateJob(created.job.id, {
            status: "failed",
            error: {
              message: error.message || String(error),
              stack: error.stack || "",
            },
          });

          return sendJson(res, 500, {
            ok: false,
            eventId,
            jobId: failed?.id,
            error: failed?.error?.message || "dispatch failed",
          });
        }
      }

      if (req.method === "GET" && pathname === "/v1/jobs") {
        const jobs = jobStore.listJobs({ status: searchParams.get("status") || undefined });
        return sendJson(res, 200, { ok: true, count: jobs.length, jobs });
      }

      if (req.method === "GET" && pathname.startsWith("/v1/jobs/")) {
        const jobId = routeParam(pathname, "/v1/jobs/");
        const job = jobId ? jobStore.getJob(jobId) : null;
        if (!job) {
          return sendJson(res, 404, { ok: false, error: "Job not found" });
        }
        return sendJson(res, 200, { ok: true, job });
      }

      if (req.method === "POST" && pathname.endsWith("/re-dispatch") && pathname.startsWith("/v1/jobs/")) {
        const prefix = "/v1/jobs/";
        const raw = pathname.slice(prefix.length).replace("/re-dispatch", "");
        const jobId = raw && !raw.includes("/") ? decodeURIComponent(raw) : null;
        const job = jobId ? jobStore.getJob(jobId) : null;

        if (!job) {
          return sendJson(res, 404, { ok: false, error: "Job not found" });
        }

        const body = await readJsonBody(req);
        const plan = await dispatchToAgent({
          event: job.eventPayload,
          resolvedConfig: job.resolvedConfig,
          skillsRoot,
          provider,
          mode: body.dispatchMode || dispatchMode,
        });

        const statusMap = {
          planned: "planned",
          dispatched: "dispatched",
          completed: "completed",
        };

        const status = statusMap[plan.dispatchStatus] || "planned";
        const updated = await jobStore.updateJob(job.id, {
          status,
          executionPlan: redactExecutionPlan(plan),
          result: plan.result || null,
          error: null,
        });

        return sendJson(res, 200, { ok: true, job: updated });
      }

      return sendJson(res, 404, { ok: false, error: "Not Found" });
    } catch (error) {
      return sendJson(res, error.statusCode || 500, {
        ok: false,
        error: error.message || "Internal Server Error",
      });
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));

  return {
    server,
    port: server.address().port,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        }),
      ),
  };
}

async function main() {
  const instance = await startServer();
  // eslint-disable-next-line no-console
  console.log(`repair-execution-system running on http://${process.env.HOST || "127.0.0.1"}:${instance.port}`);
}

if (process.argv[1] === __filename) {
  main().catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exitCode = 1;
  });
}
