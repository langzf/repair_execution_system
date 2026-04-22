const views = [
  { id: "overview", title: "系统概览", subtitle: "查看服务状态与配置规模" },
  { id: "repositories", title: "仓库配置", subtitle: "管理可修复仓库及分支策略" },
  { id: "credentials", title: "凭据配置", subtitle: "管理环境变量引用凭据" },
  { id: "executors", title: "执行器配置", subtitle: "管理 OpenClaw / Codex / Claude 执行节点" },
  { id: "trigger", title: "事件触发", subtitle: "提交 bug 事件并生成修复任务" },
  { id: "jobs", title: "任务中心", subtitle: "查询任务与重新派发" },
];

const state = {
  repositories: [],
  credentials: [],
  executors: [],
  jobs: [],
};

function qs(selector) {
  return document.querySelector(selector);
}

function parseCsv(value) {
  return String(value || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

function json(value) {
  return JSON.stringify(value, null, 2);
}

function setStatus(text, ok = true) {
  const el = qs("#status-text");
  el.textContent = text;
  el.className = ok ? "status-ok" : "status-err";
}

async function api(path, init = {}) {
  const res = await fetch(path, {
    headers: {
      "content-type": "application/json",
      ...(init.headers || {}),
    },
    ...init,
  });

  const raw = await res.text();
  let body = null;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    body = { ok: false, raw };
  }

  if (!res.ok) {
    const error = new Error(body.error || `Request failed: ${res.status}`);
    error.status = res.status;
    error.body = body;
    throw error;
  }

  return body;
}

function buildNav() {
  const nav = qs("#nav");
  nav.innerHTML = "";

  for (const view of views) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = view.title;
    btn.dataset.view = view.id;
    btn.addEventListener("click", () => setView(view.id));
    nav.appendChild(btn);
  }

  setView("overview");
}

function setView(viewId) {
  for (const panel of document.querySelectorAll(".panel")) {
    panel.classList.toggle("hidden", panel.dataset.view !== viewId);
  }

  for (const btn of document.querySelectorAll(".nav button")) {
    btn.classList.toggle("active", btn.dataset.view === viewId);
  }

  const target = views.find((item) => item.id === viewId);
  qs("#view-title").textContent = target?.title || "控制台";
  qs("#view-subtitle").textContent = target?.subtitle || "";
}

function fillRepoForm(item) {
  const form = qs("#repo-form");
  form.repoKey.value = item.repoKey || "";
  form.provider.value = item.provider || "git";
  form.repoUrl.value = item.repoUrl || "";
  form.localPath.value = item.localPath || "";
  form.stableBranch.value = item.stableBranch || "main";
  form.credentialRef.value = item.credentialRef || "";
  form.services.value = (item.match?.services || []).join(", ");
  form.branchPrefix.value = item.delivery?.branchPrefix || "bugfix";
  form.pushRemote.value = item.delivery?.pushRemote || "origin";
  form.lintCommands.value = (item.qualityGate?.lintCommands || []).join(", ");
  form.testCommands.value = (item.qualityGate?.testCommands || []).join(", ");
  form.isDefault.checked = Boolean(item.isDefault);
  form.autoPush.checked = Boolean(item.delivery?.autoPush);
  form.openPr.checked = Boolean(item.delivery?.openPr);
  form.allowSkip.checked = Boolean(item.qualityGate?.allowSkip);
}

function fillCredentialForm(item) {
  const form = qs("#credential-form");
  form.credentialKey.value = item.credentialKey || "";
  form.type.value = item.type || "token";
  form.tokenEnv.value = item.refs?.tokenEnv || "";
  form.usernameEnv.value = item.refs?.usernameEnv || "";
  form.passwordEnv.value = item.refs?.passwordEnv || "";
  form.sshKeyPathEnv.value = item.refs?.sshKeyPathEnv || "";
  form.knownHostsPathEnv.value = item.refs?.knownHostsPathEnv || "";
  form.note.value = item.note || "";
}

function fillExecutorForm(item) {
  const form = qs("#executor-form");
  form.executorKey.value = item.executorKey || "";
  form.kind.value = item.kind || "openclaw-gateway";
  form.endpoint.value = item.endpoint || "";
  form.executePath.value = item.executePath || "/v1/execute-repair";
  form.healthPath.value = item.healthPath || "/health";
  form.chatPath.value = item.chat?.path || "/v1/chat/completions";
  form.chatModel.value = item.chat?.model || "";
  form.credentialRef.value = item.credentialRef || "";
  form.priority.value = String(item.priority ?? 100);
  form.repoKeys.value = (item.match?.repoKeys || []).join(", ");
  form.services.value = (item.match?.services || []).join(", ");
  form.tags.value = (item.match?.tags || []).join(", ");
  form.preferredAgents.value = (item.agents?.preferred || []).join(", ");
  form.fallbackAgents.value = (item.agents?.fallback || []).join(", ");
  form.machineLabel.value = item.machine?.label || "";
  form.machineRegion.value = item.machine?.region || "";
  form.maxConcurrent.value = String(item.capacity?.maxConcurrent || 1);
  form.enabled.checked = Boolean(item.enabled ?? true);
  form.isDefault.checked = Boolean(item.isDefault);
}

function renderRepositories() {
  const wrap = qs("#repo-list");
  if (state.repositories.length === 0) {
    wrap.innerHTML = '<div class="item"><p class="meta">暂无仓库配置</p></div>';
    return;
  }

  wrap.innerHTML = "";
  for (const item of state.repositories) {
    const node = document.createElement("div");
    node.className = "item";
    node.innerHTML = `
      <div class="item-top">
        <h4>${item.repoKey}</h4>
        <button class="btn btn-ghost" type="button" data-edit-repo="${item.repoKey}">编辑</button>
      </div>
      <div class="meta">${item.provider} | branch=${item.stableBranch} | default=${item.isDefault}</div>
      <div class="meta">service: ${(item.match?.services || []).join(", ") || "-"}</div>
      <div class="meta">repoUrl: ${item.repoUrl || "-"}</div>
      <div class="meta">localPath: ${item.localPath || "-"}</div>
    `;
    wrap.appendChild(node);
  }

  for (const btn of wrap.querySelectorAll("[data-edit-repo]")) {
    btn.addEventListener("click", () => {
      const repoKey = btn.dataset.editRepo;
      const item = state.repositories.find((it) => it.repoKey === repoKey);
      if (item) {
        fillRepoForm(item);
        setStatus(`已加载仓库 ${repoKey} 到表单`);
      }
    });
  }
}

function renderCredentials() {
  const wrap = qs("#credential-list");
  if (state.credentials.length === 0) {
    wrap.innerHTML = '<div class="item"><p class="meta">暂无凭据配置</p></div>';
    return;
  }

  wrap.innerHTML = "";
  for (const item of state.credentials) {
    const node = document.createElement("div");
    node.className = "item";
    node.innerHTML = `
      <div class="item-top">
        <h4>${item.credentialKey}</h4>
        <button class="btn btn-ghost" type="button" data-edit-credential="${item.credentialKey}">编辑</button>
      </div>
      <div class="meta">type=${item.type}</div>
      <div class="meta">tokenEnv=${item.refs?.tokenEnv || "-"} userEnv=${item.refs?.usernameEnv || "-"}</div>
      <div class="meta">note=${item.note || "-"}</div>
    `;
    wrap.appendChild(node);
  }

  for (const btn of wrap.querySelectorAll("[data-edit-credential]")) {
    btn.addEventListener("click", () => {
      const credentialKey = btn.dataset.editCredential;
      const item = state.credentials.find((it) => it.credentialKey === credentialKey);
      if (item) {
        fillCredentialForm(item);
        setStatus(`已加载凭据 ${credentialKey} 到表单`);
      }
    });
  }
}

function renderExecutors() {
  const wrap = qs("#executor-list");
  if (state.executors.length === 0) {
    wrap.innerHTML = '<div class="item"><p class="meta">暂无执行器配置</p></div>';
    return;
  }

  wrap.innerHTML = "";
  for (const item of state.executors) {
    const node = document.createElement("div");
    node.className = "item";
    node.innerHTML = `
      <div class="item-top">
        <h4>${item.executorKey}</h4>
        <div class="inline-tools">
          <button class="btn btn-ghost" type="button" data-health-executor="${item.executorKey}">健康检查</button>
          <button class="btn btn-ghost" type="button" data-chat-executor="${item.executorKey}">对话测试</button>
          <button class="btn btn-ghost" type="button" data-edit-executor="${item.executorKey}">编辑</button>
        </div>
      </div>
      <div class="meta">kind=${item.kind} | enabled=${item.enabled} | priority=${item.priority}</div>
      <div class="meta">endpoint=${item.endpoint}</div>
      <div class="meta">chatPath=${item.chat?.path || "/v1/chat/completions"} | chatModel=${item.chat?.model || "-"}</div>
      <div class="meta">service: ${(item.match?.services || []).join(", ") || "-"}</div>
      <div class="meta">repoKeys: ${(item.match?.repoKeys || []).join(", ") || "-"}</div>
    `;
    wrap.appendChild(node);
  }

  for (const btn of wrap.querySelectorAll("[data-edit-executor]")) {
    btn.addEventListener("click", () => {
      const executorKey = btn.dataset.editExecutor;
      const item = state.executors.find((it) => it.executorKey === executorKey);
      if (item) {
        fillExecutorForm(item);
        setStatus(`已加载执行器 ${executorKey} 到表单`);
      }
    });
  }

  for (const btn of wrap.querySelectorAll("[data-health-executor]")) {
    btn.addEventListener("click", async () => {
      const executorKey = btn.dataset.healthExecutor;
      try {
        const result = await api(`/v1/config/executors/${encodeURIComponent(executorKey)}/health-check`, {
          method: "POST",
        });
        setStatus(`健康检查通过: ${executorKey}`);
        qs("#job-detail").textContent = json(result);
      } catch (error) {
        qs("#job-detail").textContent = json(error.body || { error: error.message });
        setStatus(`健康检查失败: ${executorKey}`, false);
      }
    });
  }

  for (const btn of wrap.querySelectorAll("[data-chat-executor]")) {
    btn.addEventListener("click", async () => {
      const executorKey = btn.dataset.chatExecutor;
      const item = state.executors.find((it) => it.executorKey === executorKey);
      const form = qs("#executor-chat-form");
      form.executorKey.value = executorKey;
      if (item) {
        form.chatPath.value = item.chat?.path || "/v1/chat/completions";
        form.model.value = item.chat?.model || "";
      }
      setStatus(`已切换到执行器对话测试: ${executorKey}`);
      setView("executors");
    });
  }
}

function renderJobs() {
  const wrap = qs("#job-list");
  if (state.jobs.length === 0) {
    wrap.innerHTML = '<div class="item"><p class="meta">暂无任务</p></div>';
    return;
  }

  wrap.innerHTML = "";
  for (const job of state.jobs) {
    const node = document.createElement("div");
    const repoKey = job.resolvedConfig?.repository?.repoKey || "-";
    const executorKey = job.resolvedConfig?.executor?.executorKey || "-";
    node.className = "item";
    node.innerHTML = `
      <div class="item-top">
        <h4>${job.id}</h4>
        <button class="btn btn-ghost" type="button" data-view-job="${job.id}">详情</button>
      </div>
      <div class="meta">status=${job.status} | eventId=${job.eventId}</div>
      <div class="meta">repo=${repoKey} | executor=${executorKey}</div>
      <div class="meta">updatedAt=${job.updatedAt}</div>
    `;
    wrap.appendChild(node);
  }

  for (const btn of wrap.querySelectorAll("[data-view-job]")) {
    btn.addEventListener("click", async () => {
      const jobId = btn.dataset.viewJob;
      qs("#redispatch-form").jobId.value = jobId;
      await loadJobDetail(jobId);
    });
  }
}

async function loadOverview() {
  const [health, repos, executors, info] = await Promise.all([
    api("/health"),
    api("/v1/config/repositories"),
    api("/v1/config/executors"),
    api("/v1/info"),
  ]);

  qs("#stat-health").textContent = health.ok ? "OK" : "ERROR";
  qs("#stat-repos").textContent = String(repos.count || 0);
  qs("#stat-executors").textContent = String(executors.count || 0);
  qs("#info-json").textContent = json(info);
}

async function loadRepositories() {
  const body = await api("/v1/config/repositories");
  state.repositories = body.repositories || [];
  renderRepositories();
}

async function loadCredentials() {
  const body = await api("/v1/config/credentials");
  state.credentials = body.credentials || [];
  renderCredentials();
}

async function loadExecutors() {
  const body = await api("/v1/config/executors");
  state.executors = body.executors || [];
  renderExecutors();
}

async function loadJobs() {
  const status = qs("#jobs-filter-status").value;
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const body = await api(`/v1/jobs${query}`);
  state.jobs = body.jobs || [];
  renderJobs();
}

async function loadJobDetail(jobId) {
  try {
    const body = await api(`/v1/jobs/${encodeURIComponent(jobId)}`);
    qs("#job-detail").textContent = json(body);
    setStatus(`已加载任务 ${jobId}`);
  } catch (error) {
    qs("#job-detail").textContent = json(error.body || { error: error.message });
    setStatus(`加载任务失败: ${jobId}`, false);
  }
}

function bindRepoForm() {
  const form = qs("#repo-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      repoKey: form.repoKey.value.trim(),
      provider: form.provider.value.trim() || "git",
      repoUrl: form.repoUrl.value.trim() || null,
      localPath: form.localPath.value.trim() || null,
      stableBranch: form.stableBranch.value.trim() || "main",
      credentialRef: form.credentialRef.value.trim() || null,
      isDefault: form.isDefault.checked,
      match: {
        services: parseCsv(form.services.value),
      },
      delivery: {
        branchPrefix: form.branchPrefix.value.trim() || "bugfix",
        pushRemote: form.pushRemote.value.trim() || "origin",
        autoPush: form.autoPush.checked,
        openPr: form.openPr.checked,
      },
      qualityGate: {
        lintCommands: parseCsv(form.lintCommands.value),
        testCommands: parseCsv(form.testCommands.value),
        allowSkip: form.allowSkip.checked,
      },
    };

    try {
      await api("/v1/config/repositories", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      await Promise.all([loadRepositories(), loadOverview()]);
      setStatus(`仓库配置已保存: ${payload.repoKey}`);
    } catch (error) {
      setStatus(`仓库保存失败: ${error.message}`, false);
    }
  });

  qs("#repo-refresh-btn").addEventListener("click", async () => {
    try {
      await loadRepositories();
      setStatus("仓库列表已刷新");
    } catch (error) {
      setStatus(`仓库刷新失败: ${error.message}`, false);
    }
  });

  qs("#repo-reset-btn").addEventListener("click", () => form.reset());
}

function bindCredentialForm() {
  const form = qs("#credential-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      credentialKey: form.credentialKey.value.trim(),
      type: form.type.value.trim() || "token",
      refs: {
        tokenEnv: form.tokenEnv.value.trim() || null,
        usernameEnv: form.usernameEnv.value.trim() || null,
        passwordEnv: form.passwordEnv.value.trim() || null,
        sshKeyPathEnv: form.sshKeyPathEnv.value.trim() || null,
        knownHostsPathEnv: form.knownHostsPathEnv.value.trim() || null,
      },
      note: form.note.value.trim(),
    };

    try {
      await api("/v1/config/credentials", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      await loadCredentials();
      setStatus(`凭据配置已保存: ${payload.credentialKey}`);
    } catch (error) {
      setStatus(`凭据保存失败: ${error.message}`, false);
    }
  });

  qs("#credential-refresh-btn").addEventListener("click", async () => {
    try {
      await loadCredentials();
      setStatus("凭据列表已刷新");
    } catch (error) {
      setStatus(`凭据刷新失败: ${error.message}`, false);
    }
  });

  qs("#credential-reset-btn").addEventListener("click", () => form.reset());
}

function bindExecutorForm() {
  const form = qs("#executor-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const payload = {
      executorKey: form.executorKey.value.trim(),
      kind: form.kind.value.trim() || "openclaw-gateway",
      endpoint: form.endpoint.value.trim(),
      executePath: form.executePath.value.trim() || "/v1/execute-repair",
      healthPath: form.healthPath.value.trim() || "/health",
      chat: {
        path: form.chatPath.value.trim() || "/v1/chat/completions",
        model: form.chatModel.value.trim() || null,
      },
      credentialRef: form.credentialRef.value.trim() || null,
      priority: Number(form.priority.value || 100),
      enabled: form.enabled.checked,
      isDefault: form.isDefault.checked,
      match: {
        repoKeys: parseCsv(form.repoKeys.value),
        services: parseCsv(form.services.value),
        tags: parseCsv(form.tags.value),
      },
      agents: {
        preferred: parseCsv(form.preferredAgents.value),
        fallback: parseCsv(form.fallbackAgents.value),
      },
      machine: {
        label: form.machineLabel.value.trim() || null,
        region: form.machineRegion.value.trim() || null,
      },
      capacity: {
        maxConcurrent: Math.max(1, Number(form.maxConcurrent.value || 1)),
      },
    };

    try {
      await api("/v1/config/executors", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      await Promise.all([loadExecutors(), loadOverview()]);
      setStatus(`执行器配置已保存: ${payload.executorKey}`);
    } catch (error) {
      setStatus(`执行器保存失败: ${error.message}`, false);
    }
  });

  qs("#executor-refresh-btn").addEventListener("click", async () => {
    try {
      await loadExecutors();
      setStatus("执行器列表已刷新");
    } catch (error) {
      setStatus(`执行器刷新失败: ${error.message}`, false);
    }
  });

  qs("#executor-reset-btn").addEventListener("click", () => form.reset());
}

function bindExecutorChatTest() {
  const form = qs("#executor-chat-form");
  const resultEl = qs("#executor-chat-result");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const executorKey = form.executorKey.value.trim();
    if (!executorKey) {
      setStatus("executorKey 不能为空", false);
      return;
    }

    const payload = {
      prompt: form.prompt.value.trim(),
      chatPath: form.chatPath.value.trim() || "/v1/chat/completions",
      model: form.model.value.trim() || null,
      temperature: Number(form.temperature.value || 0.1),
      maxTokens: Math.max(1, Number(form.maxTokens.value || 256)),
      timeoutMs: Math.max(1000, Number(form.timeoutMs.value || 20000)),
      includeHealthCheck: form.includeHealthCheck.checked,
    };

    try {
      const result = await api(`/v1/config/executors/${encodeURIComponent(executorKey)}/conversation-test`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      resultEl.textContent = json(result);
      setStatus(`执行器对话测试通过: ${executorKey}`);
    } catch (error) {
      resultEl.textContent = json(error.body || { error: error.message });
      setStatus(`执行器对话测试失败: ${executorKey}`, false);
    }
  });
}

function bindTriggerForm() {
  const form = qs("#trigger-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      eventId: form.eventId.value.trim(),
      dispatchMode: form.dispatchMode.value,
      bug: {
        bugId: form.bugId.value.trim(),
        title: form.title.value.trim(),
        service: form.service.value.trim() || null,
        severity: form.severity.value,
        description: form.description.value.trim() || "",
        tags: parseCsv(form.tags.value),
        sampleLogs: form.sampleLog.value.trim()
          ? [
              {
                source: "manual",
                content: form.sampleLog.value.trim(),
                service: form.service.value.trim() || null,
              },
            ]
          : [],
      },
    };

    const repoKey = form.repoKey.value.trim();
    if (repoKey) {
      payload.repoKey = repoKey;
    }

    try {
      const result = await api("/v1/repair-events", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      qs("#trigger-result").textContent = json(result);
      await Promise.all([loadJobs(), loadOverview()]);
      setStatus(`事件已接收: ${payload.eventId}`);
    } catch (error) {
      qs("#trigger-result").textContent = json(error.body || { error: error.message });
      setStatus(`事件提交失败: ${error.message}`, false);
    }
  });
}

function bindJobs() {
  qs("#jobs-refresh-btn").addEventListener("click", async () => {
    try {
      await loadJobs();
      setStatus("任务列表已刷新");
    } catch (error) {
      setStatus(`任务刷新失败: ${error.message}`, false);
    }
  });

  qs("#jobs-filter-status").addEventListener("change", () => {
    loadJobs().catch((error) => setStatus(`任务刷新失败: ${error.message}`, false));
  });

  qs("#redispatch-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const jobId = form.jobId.value.trim();
    if (!jobId) {
      setStatus("jobId 不能为空", false);
      return;
    }

    try {
      const result = await api(`/v1/jobs/${encodeURIComponent(jobId)}/re-dispatch`, {
        method: "POST",
        body: JSON.stringify({ dispatchMode: form.dispatchMode.value }),
      });
      qs("#job-detail").textContent = json(result);
      await loadJobs();
      setStatus(`任务已重新派发: ${jobId}`);
    } catch (error) {
      qs("#job-detail").textContent = json(error.body || { error: error.message });
      setStatus(`重新派发失败: ${error.message}`, false);
    }
  });
}

function bindGlobalActions() {
  qs("#refresh-all-btn").addEventListener("click", () => {
    bootstrap().catch((error) => setStatus(`全量刷新失败: ${error.message}`, false));
  });

  qs("#refresh-info-btn").addEventListener("click", async () => {
    try {
      await loadOverview();
      setStatus("系统信息已刷新");
    } catch (error) {
      setStatus(`系统信息刷新失败: ${error.message}`, false);
    }
  });
}

async function bootstrap() {
  await Promise.all([loadOverview(), loadRepositories(), loadCredentials(), loadExecutors(), loadJobs()]);
}

async function init() {
  buildNav();
  bindGlobalActions();
  bindRepoForm();
  bindCredentialForm();
  bindExecutorForm();
  bindExecutorChatTest();
  bindTriggerForm();
  bindJobs();

  try {
    await bootstrap();
    setStatus("控制台已就绪");
  } catch (error) {
    setStatus(`初始化失败: ${error.message}`, false);
  }
}

init();
