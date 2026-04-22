import { ensureJsonFile, readJsonFile, writeJsonFile, clone } from "./json-file.js";
import { nowIso } from "./ids.js";

const DEFAULT_STATE = {
  repositories: [],
  credentials: [],
  executors: [],
  updatedAt: null,
};

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function mergeUnique(values = []) {
  return Array.from(new Set(values.filter(Boolean)));
}

function normalizePath(path, fallback) {
  const value = String(path || fallback || "").trim();
  if (!value) {
    return fallback;
  }
  return value.startsWith("/") ? value : `/${value}`;
}

function sanitizeRepo(input, existing = {}) {
  const repoKey = String(input.repoKey || existing.repoKey || "").trim();
  if (!repoKey) {
    throw new Error("repoKey is required");
  }

  const repoUrl = input.repoUrl ?? existing.repoUrl ?? null;
  const localPath = input.localPath ?? existing.localPath ?? null;
  if (!repoUrl && !localPath) {
    throw new Error("repoUrl or localPath is required");
  }

  return {
    repoKey,
    provider: input.provider ?? existing.provider ?? "git",
    repoUrl,
    localPath,
    stableBranch: input.stableBranch ?? existing.stableBranch ?? "main",
    pathHints: asArray(input.pathHints ?? existing.pathHints).map(String),
    credentialRef: input.credentialRef ?? existing.credentialRef ?? null,
    isDefault: Boolean(input.isDefault ?? existing.isDefault ?? false),
    match: {
      services: asArray(input.match?.services ?? existing.match?.services).map(String),
      fingerprints: asArray(input.match?.fingerprints ?? existing.match?.fingerprints).map(String),
    },
    delivery: {
      branchPrefix: input.delivery?.branchPrefix ?? existing.delivery?.branchPrefix ?? "bugfix",
      pushRemote: input.delivery?.pushRemote ?? existing.delivery?.pushRemote ?? "origin",
      autoPush: Boolean(input.delivery?.autoPush ?? existing.delivery?.autoPush ?? false),
      openPr: Boolean(input.delivery?.openPr ?? existing.delivery?.openPr ?? false),
      author: {
        name: input.delivery?.author?.name ?? existing.delivery?.author?.name ?? "repair-bot",
        email: input.delivery?.author?.email ?? existing.delivery?.author?.email ?? "repair-bot@example.com",
      },
    },
    qualityGate: {
      lintCommands: asArray(input.qualityGate?.lintCommands ?? existing.qualityGate?.lintCommands).map(String),
      testCommands: asArray(input.qualityGate?.testCommands ?? existing.qualityGate?.testCommands).map(String),
      allowSkip: Boolean(input.qualityGate?.allowSkip ?? existing.qualityGate?.allowSkip ?? false),
    },
    updatedAt: nowIso(),
  };
}

function sanitizeCredential(input, existing = {}) {
  const credentialKey = String(input.credentialKey || existing.credentialKey || "").trim();
  if (!credentialKey) {
    throw new Error("credentialKey is required");
  }

  const refs = {
    tokenEnv: input.refs?.tokenEnv ?? existing.refs?.tokenEnv ?? null,
    usernameEnv: input.refs?.usernameEnv ?? existing.refs?.usernameEnv ?? null,
    passwordEnv: input.refs?.passwordEnv ?? existing.refs?.passwordEnv ?? null,
    sshKeyPathEnv: input.refs?.sshKeyPathEnv ?? existing.refs?.sshKeyPathEnv ?? null,
    knownHostsPathEnv: input.refs?.knownHostsPathEnv ?? existing.refs?.knownHostsPathEnv ?? null,
  };

  return {
    credentialKey,
    type: input.type ?? existing.type ?? "token",
    refs,
    note: input.note ?? existing.note ?? "",
    updatedAt: nowIso(),
  };
}

function sanitizeExecutor(input, existing = {}) {
  const executorKey = String(input.executorKey || existing.executorKey || "").trim();
  if (!executorKey) {
    throw new Error("executorKey is required");
  }

  const endpoint = String(input.endpoint ?? existing.endpoint ?? "").trim();
  if (!endpoint) {
    throw new Error("endpoint is required");
  }

  const priorityRaw = Number(input.priority ?? existing.priority ?? 100);
  const priority = Number.isFinite(priorityRaw) ? priorityRaw : 100;

  return {
    executorKey,
    kind: input.kind ?? existing.kind ?? "openclaw-gateway",
    endpoint,
    executePath: normalizePath(input.executePath ?? existing.executePath, "/v1/execute-repair"),
    healthPath: normalizePath(input.healthPath ?? existing.healthPath, "/health"),
    credentialRef: input.credentialRef ?? existing.credentialRef ?? null,
    enabled: Boolean(input.enabled ?? existing.enabled ?? true),
    isDefault: Boolean(input.isDefault ?? existing.isDefault ?? false),
    priority,
    match: {
      repoKeys: asArray(input.match?.repoKeys ?? existing.match?.repoKeys).map(String),
      services: asArray(input.match?.services ?? existing.match?.services).map(String),
      tags: asArray(input.match?.tags ?? existing.match?.tags).map(String),
    },
    agents: {
      preferred: asArray(input.agents?.preferred ?? existing.agents?.preferred).map(String),
      fallback: asArray(input.agents?.fallback ?? existing.agents?.fallback).map(String),
    },
    machine: {
      label: input.machine?.label ?? existing.machine?.label ?? null,
      region: input.machine?.region ?? existing.machine?.region ?? null,
    },
    capacity: {
      maxConcurrent: Number(input.capacity?.maxConcurrent ?? existing.capacity?.maxConcurrent ?? 1) || 1,
    },
    chat: {
      protocol: input.chat?.protocol ?? existing.chat?.protocol ?? "openai-chat-completions",
      path: normalizePath(input.chat?.path ?? existing.chat?.path, "/v1/chat/completions"),
      model: input.chat?.model ?? existing.chat?.model ?? null,
    },
    updatedAt: nowIso(),
  };
}

function resolveCredentialRuntime(credential) {
  if (!credential) {
    return null;
  }

  const envStatus = {};
  for (const [key, envName] of Object.entries(credential.refs || {})) {
    if (!envName) {
      envStatus[key] = { envName: null, present: false };
      continue;
    }
    envStatus[key] = {
      envName,
      present: Boolean(process.env[envName]),
    };
  }

  return {
    credentialKey: credential.credentialKey,
    type: credential.type,
    refs: credential.refs,
    envStatus,
    note: credential.note,
  };
}

function pickByRoundRobin(candidates, bucketKey, cursor) {
  if (candidates.length === 1) {
    return candidates[0];
  }

  const index = (cursor[bucketKey] || 0) % candidates.length;
  cursor[bucketKey] = index + 1;
  return candidates[index];
}

function executorMatch(executor, { repoKey, service, tags }) {
  if (!executor.enabled) {
    return false;
  }

  const repoRules = asArray(executor.match?.repoKeys);
  if (repoRules.length > 0 && !repoRules.includes(repoKey)) {
    return false;
  }

  const serviceRules = asArray(executor.match?.services);
  if (serviceRules.length > 0 && (!service || !serviceRules.includes(service))) {
    return false;
  }

  const tagRules = asArray(executor.match?.tags);
  if (tagRules.length > 0) {
    const overlap = tags.some((tag) => tagRules.includes(tag));
    if (!overlap) {
      return false;
    }
  }

  return true;
}

export class ConfigStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = clone(DEFAULT_STATE);
    this.rrCursor = {};
  }

  async init() {
    await ensureJsonFile(this.filePath, DEFAULT_STATE);
    const parsed = await readJsonFile(this.filePath, DEFAULT_STATE);
    this.state = {
      repositories: asArray(parsed.repositories),
      credentials: asArray(parsed.credentials),
      executors: asArray(parsed.executors),
      updatedAt: parsed.updatedAt || null,
    };
  }

  async persist() {
    this.state.updatedAt = nowIso();
    await writeJsonFile(this.filePath, this.state);
  }

  listRepositories() {
    return clone(this.state.repositories);
  }

  getRepository(repoKey) {
    return clone(this.state.repositories.find((item) => item.repoKey === repoKey) || null);
  }

  async upsertRepository(input) {
    const existing = this.state.repositories.find((item) => item.repoKey === input.repoKey) || {};
    const next = sanitizeRepo(input, existing);

    const index = this.state.repositories.findIndex((item) => item.repoKey === next.repoKey);
    if (index >= 0) {
      this.state.repositories[index] = next;
    } else {
      this.state.repositories.push(next);
    }

    await this.persist();
    return clone(next);
  }

  listCredentials() {
    return clone(this.state.credentials);
  }

  getCredential(credentialKey) {
    return clone(this.state.credentials.find((item) => item.credentialKey === credentialKey) || null);
  }

  async upsertCredential(input) {
    const existing = this.state.credentials.find((item) => item.credentialKey === input.credentialKey) || {};
    const next = sanitizeCredential(input, existing);

    const index = this.state.credentials.findIndex((item) => item.credentialKey === next.credentialKey);
    if (index >= 0) {
      this.state.credentials[index] = next;
    } else {
      this.state.credentials.push(next);
    }

    await this.persist();
    return clone(next);
  }

  listExecutors() {
    return clone(this.state.executors);
  }

  getExecutor(executorKey) {
    return clone(this.state.executors.find((item) => item.executorKey === executorKey) || null);
  }

  async upsertExecutor(input) {
    const existing = this.state.executors.find((item) => item.executorKey === input.executorKey) || {};
    const next = sanitizeExecutor(input, existing);

    const index = this.state.executors.findIndex((item) => item.executorKey === next.executorKey);
    if (index >= 0) {
      this.state.executors[index] = next;
    } else {
      this.state.executors.push(next);
    }

    await this.persist();
    return clone(next);
  }

  resolveForEvent(event) {
    const repoKey = event.repoKey || event.targetRepo?.repoKey || null;
    const service =
      event.bug?.service ||
      event.bug?.sampleLogs?.[0]?.service ||
      event.source?.service ||
      null;

    let repo = null;
    let matchedBy = "repoKey";

    if (repoKey) {
      repo = this.state.repositories.find((item) => item.repoKey === repoKey) || null;
    }

    if (!repo && service) {
      repo = this.state.repositories.find((item) => asArray(item.match?.services).includes(service)) || null;
      if (repo) {
        matchedBy = `service:${service}`;
      }
    }

    if (!repo) {
      repo = this.state.repositories.find((item) => item.isDefault) || null;
      if (repo) {
        matchedBy = "default";
      }
    }

    if (!repo) {
      throw new Error("No repository profile matched this event");
    }

    const override = event.targetRepo || {};
    const mergedRepo = {
      ...repo,
      repoUrl: override.repoUrl ?? repo.repoUrl,
      localPath: override.localPath ?? repo.localPath,
      stableBranch: override.stableBranch ?? repo.stableBranch,
      pathHints: mergeUnique([...(repo.pathHints || []), ...(override.pathHints || [])]),
      credentialRef: override.credentialRef ?? repo.credentialRef,
    };

    if (!mergedRepo.repoUrl && !mergedRepo.localPath) {
      throw new Error("Resolved repository has neither repoUrl nor localPath");
    }

    const delivery = {
      ...(repo.delivery || {}),
      ...(event.delivery || {}),
      author: {
        ...(repo.delivery?.author || {}),
        ...(event.delivery?.author || {}),
      },
    };

    const qualityGate = {
      ...(repo.qualityGate || {}),
      ...(event.qualityGate || {}),
      lintCommands: asArray(event.qualityGate?.lintCommands ?? repo.qualityGate?.lintCommands).map(String),
      testCommands: asArray(event.qualityGate?.testCommands ?? repo.qualityGate?.testCommands).map(String),
      allowSkip: Boolean(event.qualityGate?.allowSkip ?? repo.qualityGate?.allowSkip ?? false),
    };

    const repoCredentialRef =
      event.credentialRef || delivery.credentialRef || mergedRepo.credentialRef || null;
    const repoCredential = repoCredentialRef ? this.getCredential(repoCredentialRef) : null;

    if (repoCredentialRef && !repoCredential) {
      throw new Error(`credential profile not found: ${repoCredentialRef}`);
    }

    const explicitExecutorKey = event.executor?.executorKey || event.executorKey || null;
    let executorCandidates = [];

    if (explicitExecutorKey) {
      const explicit = this.state.executors.find((item) => item.executorKey === explicitExecutorKey) || null;
      if (!explicit) {
        throw new Error(`executor profile not found: ${explicitExecutorKey}`);
      }
      if (!explicit.enabled) {
        throw new Error(`executor is disabled: ${explicitExecutorKey}`);
      }
      executorCandidates = [explicit];
    } else {
      const tags = asArray(event.tags).map(String);
      executorCandidates = this.state.executors.filter((item) =>
        executorMatch(item, {
          repoKey: mergedRepo.repoKey,
          service,
          tags,
        }),
      );

      if (executorCandidates.length === 0) {
        executorCandidates = this.state.executors.filter((item) => item.enabled && item.isDefault);
      }

      if (executorCandidates.length === 0) {
        executorCandidates = this.state.executors.filter((item) => item.enabled);
      }
    }

    if (executorCandidates.length === 0) {
      throw new Error("No executor profile matched this event");
    }

    executorCandidates.sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority;
      }
      return a.executorKey.localeCompare(b.executorKey);
    });

    const rrBucket = `${mergedRepo.repoKey}:${service || "unknown-service"}`;
    const selectedExecutor = pickByRoundRobin(executorCandidates, rrBucket, this.rrCursor);

    const executorOverride = event.executor || {};
    const mergedExecutor = {
      ...selectedExecutor,
      endpoint: executorOverride.endpoint ?? selectedExecutor.endpoint,
      executePath: normalizePath(executorOverride.executePath ?? selectedExecutor.executePath, "/v1/execute-repair"),
      healthPath: normalizePath(executorOverride.healthPath ?? selectedExecutor.healthPath, "/health"),
      credentialRef: executorOverride.credentialRef ?? selectedExecutor.credentialRef ?? null,
    };

    const executorCredentialRef = mergedExecutor.credentialRef || null;
    const executorCredential = executorCredentialRef ? this.getCredential(executorCredentialRef) : null;
    if (executorCredentialRef && !executorCredential) {
      throw new Error(`credential profile not found: ${executorCredentialRef}`);
    }

    return {
      matchedBy,
      repository: mergedRepo,
      delivery,
      qualityGate,
      repositoryCredential: resolveCredentialRuntime(repoCredential),
      executor: {
        ...mergedExecutor,
        credential: resolveCredentialRuntime(executorCredential),
      },
      routing: {
        candidateExecutors: executorCandidates.map((item) => item.executorKey),
        selectedExecutor: mergedExecutor.executorKey,
        bucket: rrBucket,
      },
    };
  }
}
