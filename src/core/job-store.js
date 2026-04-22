import { ensureJsonFile, readJsonFile, writeJsonFile, clone } from "./json-file.js";
import { generateId, nowIso } from "./ids.js";

const DEFAULT_STATE = {
  jobs: [],
  eventMap: {},
  updatedAt: null,
};

export class JobStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = clone(DEFAULT_STATE);
  }

  async init() {
    await ensureJsonFile(this.filePath, DEFAULT_STATE);
    const parsed = await readJsonFile(this.filePath, DEFAULT_STATE);
    this.state = {
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      eventMap: parsed.eventMap && typeof parsed.eventMap === "object" ? parsed.eventMap : {},
      updatedAt: parsed.updatedAt || null,
    };
  }

  async persist() {
    this.state.updatedAt = nowIso();
    await writeJsonFile(this.filePath, this.state);
  }

  listJobs({ status } = {}) {
    const jobs = this.state.jobs.filter((item) => (status ? item.status === status : true));
    jobs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return clone(jobs);
  }

  getJob(jobId) {
    return clone(this.state.jobs.find((item) => item.id === jobId) || null);
  }

  getJobByEventId(eventId) {
    const jobId = this.state.eventMap[eventId];
    if (!jobId) {
      return null;
    }
    return this.getJob(jobId);
  }

  async createOrGet({ eventId, eventPayload, resolvedConfig }) {
    const existing = this.getJobByEventId(eventId);
    if (existing) {
      return { job: existing, deduplicated: true };
    }

    const now = nowIso();
    const job = {
      id: generateId("job"),
      eventId,
      status: "accepted",
      eventPayload,
      resolvedConfig,
      executionPlan: null,
      result: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    };

    this.state.jobs.push(job);
    this.state.eventMap[eventId] = job.id;
    await this.persist();

    return { job: clone(job), deduplicated: false };
  }

  async updateJob(jobId, patch) {
    const target = this.state.jobs.find((item) => item.id === jobId);
    if (!target) {
      return null;
    }

    Object.assign(target, patch, { updatedAt: nowIso() });
    await this.persist();
    return clone(target);
  }
}
