import path from "node:path";
import { promises as fs } from "node:fs";

import { nowIso } from "./ids.js";

const SKILL_SEQUENCE = [
  "repair-workflow-orchestrator",
  "repo-prepare-and-branch",
  "root-cause-analysis-fix",
  "quality-gate-and-delivery",
  "status-sync-callback",
];

const DEFAULT_EXECUTOR_HEALTH_TIMEOUT_MS = 8000;
const DEFAULT_DISPATCH_TIMEOUT_MS = 30000;
const DEFAULT_CHAT_TIMEOUT_MS = 20000;
const DEFAULT_CHAT_PROMPT = "请返回 OK，并用一句话说明你已准备好执行代码修复任务。";
const DEFAULT_OPENCLAW_CHAT_MODEL = process.env.OPENCLAW_MODEL || "zai/glm-4.7";

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function loadOrchestratorTemplate(skillsRoot) {
  const filePath = path.join(
    skillsRoot,
    "repair-workflow-orchestrator",
    "references",
    "orchestrator-prompt-template.md",
  );
  return fs.readFile(filePath, "utf8");
}

function buildAgentInput(event, resolvedConfig) {
  return {
    event,
    execution: {
      repository: {
        repoKey: resolvedConfig.repository.repoKey,
        provider: resolvedConfig.repository.provider,
        repoUrl: resolvedConfig.repository.repoUrl,
        localPath: resolvedConfig.repository.localPath,
        stableBranch: resolvedConfig.repository.stableBranch,
        pathHints: resolvedConfig.repository.pathHints,
      },
      delivery: resolvedConfig.delivery,
      qualityGate: resolvedConfig.qualityGate,
      repositoryCredential: resolvedConfig.repositoryCredential,
      executor: {
        executorKey: resolvedConfig.executor.executorKey,
        kind: resolvedConfig.executor.kind,
        endpoint: resolvedConfig.executor.endpoint,
        executePath: resolvedConfig.executor.executePath,
        healthPath: resolvedConfig.executor.healthPath,
        agents: resolvedConfig.executor.agents,
        machine: resolvedConfig.executor.machine,
        credential: resolvedConfig.executor.credential,
      },
      routing: resolvedConfig.routing,
      matchedBy: resolvedConfig.matchedBy,
      skillSequence: SKILL_SEQUENCE,
    },
  };
}

function buildAuthHeaders(credentialRuntime) {
  if (!credentialRuntime?.refs) {
    return {};
  }

  const tokenEnv = credentialRuntime.refs.tokenEnv;
  if (tokenEnv && process.env[tokenEnv]) {
    const token = process.env[tokenEnv];
    return {
      authorization: `Bearer ${token}`,
      "x-api-key": token,
    };
  }

  const usernameEnv = credentialRuntime.refs.usernameEnv;
  const passwordEnv = credentialRuntime.refs.passwordEnv;
  if (usernameEnv && passwordEnv && process.env[usernameEnv] && process.env[passwordEnv]) {
    const token = Buffer.from(`${process.env[usernameEnv]}:${process.env[passwordEnv]}`).toString("base64");
    return {
      authorization: `Basic ${token}`,
    };
  }

  return {};
}

function parseJsonSafely(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractMessageText(content) {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }
        if (item && typeof item === "object") {
          if (typeof item.text === "string") {
            return item.text;
          }
          if (typeof item.content === "string") {
            return item.content;
          }
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function dispatchToExecutorHttp({ basePlan, resolvedConfig, timeoutMs = DEFAULT_DISPATCH_TIMEOUT_MS }) {
  const endpoint = resolvedConfig.executor.endpoint;
  const executePath = resolvedConfig.executor.executePath || "/v1/execute-repair";
  const url = new URL(executePath, endpoint).toString();

  const headers = {
    "content-type": "application/json",
    ...buildAuthHeaders(resolvedConfig.executor.credential),
  };

  const payload = {
    issuedAt: basePlan.issuedAt,
    provider: basePlan.provider,
    mode: "execute",
    skillSequence: basePlan.skillSequence,
    prompt: basePlan.prompt,
    agentInput: basePlan.agentInput,
  };

  const response = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    },
    timeoutMs,
  );

  const rawText = await response.text();
  const parsed = parseJsonSafely(rawText);
  const body = parsed || { raw: rawText };

  if (!response.ok) {
    const error = new Error(`Executor dispatch failed: status=${response.status}`);
    error.responseStatus = response.status;
    error.responseBody = body;
    throw error;
  }

  const completed = body?.status === "succeeded" || body?.status === "failed";

  return {
    ...basePlan,
    dispatchStatus: completed ? "completed" : "dispatched",
    executorResponse: {
      statusCode: response.status,
      body,
    },
    result: completed ? body : null,
  };
}

export async function dispatchToAgent({
  event,
  resolvedConfig,
  skillsRoot,
  provider = "openclaw",
  mode = "plan",
}) {
  const template = await loadOrchestratorTemplate(skillsRoot);
  const agentInput = buildAgentInput(event, resolvedConfig);

  const prompt = template.replace("{{BUG_EVENT_JSON}}", JSON.stringify(agentInput, null, 2));
  const basePlan = {
    provider,
    mode,
    issuedAt: nowIso(),
    skillSequence: SKILL_SEQUENCE,
    prompt,
    agentInput,
  };

  if (mode === "plan") {
    return {
      ...basePlan,
      dispatchStatus: "planned",
      message: "Execution plan generated. Receiver can dispatch to selected executor later.",
    };
  }

  if (mode === "mock_success") {
    return {
      ...basePlan,
      dispatchStatus: "completed",
      result: {
        status: "succeeded",
        summary: "Mock execution completed",
        changedFiles: [],
      },
    };
  }

  if (mode === "executor_http") {
    return dispatchToExecutorHttp({ basePlan, resolvedConfig });
  }

  throw new Error(`Unsupported dispatch mode: ${mode}`);
}

export async function checkExecutorHealth(executor, timeoutMs = DEFAULT_EXECUTOR_HEALTH_TIMEOUT_MS) {
  const url = new URL(executor.healthPath || "/health", executor.endpoint).toString();
  const headers = buildAuthHeaders(executor.credential);

  const response = await fetchWithTimeout(
    url,
    {
      method: "GET",
      headers,
    },
    timeoutMs,
  );

  const rawText = await response.text();
  const parsed = parseJsonSafely(rawText);

  return {
    ok: response.ok,
    statusCode: response.status,
    endpoint: executor.endpoint,
    healthPath: executor.healthPath || "/health",
    body: parsed || { raw: rawText },
    checkedAt: nowIso(),
  };
}

export async function testExecutorConversation(
  executor,
  {
    prompt = DEFAULT_CHAT_PROMPT,
    model = null,
    chatPath = null,
    timeoutMs = DEFAULT_CHAT_TIMEOUT_MS,
    temperature = 0.1,
    maxTokens = 256,
  } = {},
) {
  const path = chatPath || executor.chat?.path || "/v1/chat/completions";
  const url = new URL(path, executor.endpoint).toString();
  const headers = {
    "content-type": "application/json",
    ...buildAuthHeaders(executor.credential),
  };

  const chatModel = model || executor.chat?.model || DEFAULT_OPENCLAW_CHAT_MODEL;
  const payload = {
    model: chatModel,
    messages: [{ role: "user", content: String(prompt || DEFAULT_CHAT_PROMPT) }],
    temperature,
    max_tokens: maxTokens,
    stream: false,
  };

  const response = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    },
    timeoutMs,
  );

  const rawText = await response.text();
  const parsed = parseJsonSafely(rawText);
  const body = parsed || { raw: rawText };
  const reply =
    body?.choices?.[0]?.message?.content ||
    body?.output_text ||
    body?.message ||
    body?.summary ||
    null;

  return {
    ok: response.ok,
    statusCode: response.status,
    endpoint: executor.endpoint,
    chatPath: path,
    model: chatModel,
    replyText: extractMessageText(reply),
    body,
    checkedAt: nowIso(),
  };
}

export function redactExecutionPlan(plan) {
  const output = deepClone(plan);

  const runtimeCredentials = [
    output?.agentInput?.execution?.repositoryCredential,
    output?.agentInput?.execution?.executor?.credential,
  ];

  for (const credential of runtimeCredentials) {
    if (!credential?.envStatus) {
      continue;
    }
    for (const item of Object.values(credential.envStatus)) {
      if (item && Object.prototype.hasOwnProperty.call(item, "present")) {
        item.present = Boolean(item.present);
      }
    }
  }

  return output;
}
