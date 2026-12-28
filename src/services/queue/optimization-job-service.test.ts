import { GET, DELETE } from "@/app/api/optimize/jobs/[jobId]/route";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockBuild } from "@/mocks/build";
import { TradeItem } from "@/models";
import {
  createDurableOptimizationPayload,
  DurableOptimizationJob,
  finalizeOptimizationJob,
  OptimizationJobService,
  OptimizationQueueRedis,
} from "./optimization-job-service";

class MemoryQueueRedis implements OptimizationQueueRedis {
  configured = true;
  values = new Map<string, string>();
  lists = new Map<string, string[]>();

  private list(key: string) {
    if (!this.lists.has(key)) this.lists.set(key, []);
    return this.lists.get(key)!;
  }

  async command<T>(...command: (string | number)[]): Promise<T> {
    const [name, ...args] = command;
    let result: unknown;
    if (name === "GET") result = this.values.get(String(args[0])) ?? null;
    else if (name === "SET") { this.values.set(String(args[0]), String(args[1])); result = "OK"; }
    else if (name === "DEL") result = this.values.delete(String(args[0])) ? 1 : 0;
    else if (name === "LREM") {
      const key = String(args[0]);
      const before = this.list(key).length;
      this.lists.set(key, this.list(key).filter((value) => value !== String(args[2])));
      result = before - this.list(key).length;
    } else if (name === "EVAL") {
      const script = String(args[0]);
      const keyCount = Number(args[1]);
      const keys = args.slice(2, 2 + keyCount).map(String);
      const values = args.slice(2 + keyCount).map(String);
      if (script.includes("LLEN")) {
        const existing = this.values.get(keys[1]);
        if (existing) result = [2, existing, this.list(keys[2]).length];
        else {
          this.values.set(keys[0], values[0]);
          this.values.set(keys[1], values[3]);
          this.list(keys[2]).unshift(values[3]);
          result = [1, values[3], this.list(keys[2]).length];
        }
      } else {
        result = this.values.get(keys[0]) === values[0] && this.values.delete(keys[0]) ? 1 : 0;
      }
    } else throw new Error(`Unsupported command ${name}`);
    return result as T;
  }

  async pipeline<T extends unknown[]>(commands: (string | number)[][]): Promise<T> {
    return commands.map(([name, key]) => name === "LRANGE" ? [...this.list(String(key))] : this.list(String(key)).length) as T;
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function candidate(): TradeItem {
  return {
    id: "candidate",
    slot: "ring1",
    name: "Queued Upgrade",
    baseType: "Opal Ring",
    itemClass: "Rings",
    rarity: "rare",
    modifiers: [],
    price: { amount: 1, currency: "divine" },
    rawText: "Item Class: Rings\nRarity: RARE\nQueued Upgrade\nOpal Ring",
  };
}

function completedJob(): DurableOptimizationJob {
  const build = { ...structuredClone(mockBuild), sourceXml: "<PathOfBuilding></PathOfBuilding>" };
  const item = candidate();
  const payload = createDurableOptimizationPayload({
    build,
    budget: { amount: 5, currency: "divine" },
    goal: "dps",
    allowedSlots: ["ring1"],
    league: "Mirage",
    candidates: [item],
  });
  const improved = { ...build.metrics, totalDps: build.metrics.totalDps + 100_000 };
  const job: DurableOptimizationJob = {
    version: 1,
    id: "00000000-0000-4000-8000-000000000000",
    clientId: "browser-client-0001",
    state: "completed",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    payload,
    engineResult: {
      engineVersion: "v2.65.0",
      dpsMetric: "CombinedDPS",
      baseline: build.metrics,
      results: [{ id: "0:ring1:candidate", metrics: improved }],
    },
  };
  return job;
}

it.each(["SET", "EVAL"])("keeps a completed result recoverable after a transient %s failure", async (operation) => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://queue.invalid");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fixture");
  let stored = completedJob();
  let interrupted = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/pipeline")) return Response.json([{ result: [] }, { result: 0 }]);
    const [command, , value] = JSON.parse(String(init.body));
    if (command === operation && !interrupted) {
      interrupted = true;
      throw new Error("offline");
    }
    if (command === "GET") return Response.json({ result: JSON.stringify(stored) });
    if (command === "SET") stored = JSON.parse(value);
    return Response.json({ result: 1 });
  });
  const poll = () => GET(new Request("http://localhost/status", {
    headers: { "x-poe-client-id": stored.clientId },
  }), { params: Promise.resolve({ jobId: stored.id }) });

  const first = await poll();
  expect(stored.state).toBe("completed");
  expect(first.status).toBe(503);
  const retry = await poll();
  expect(retry.status).toBe(200);
  expect(await retry.json()).toMatchObject({ state: "completed", result: { evaluatedCandidates: 1 } });
});

it("stores the full PoB request only for the worker and finalizes its metrics into the normal result", async () => {
  const job = completedJob();
  const { payload } = job;
  expect(payload.engineRequest?.buildXml).toBe("<PathOfBuilding></PathOfBuilding>");
  expect(payload.context.build.sourceXml).toBeUndefined();
  expect(payload.context.candidates[0].rawText).toBeUndefined();

  const result = await finalizeOptimizationJob(job);
  expect(result.evaluatedCandidates).toBe(1);
  expect(result.candidateEvaluations[0]).toMatchObject({ verdict: "upgrade", qualified: true });
  expect(result.candidateEvaluations[0].changes.totalDps).toBe(100_000);
});

it("finalizes an over-budget queue result as checked but recommendation-ineligible", async () => {
  const build = { ...structuredClone(mockBuild), sourceXml: "<PathOfBuilding></PathOfBuilding>" };
  const item = { ...candidate(), price: { amount: 10_000, currency: "divine" as const } };
  const payload = createDurableOptimizationPayload({
    build,
    budget: { amount: 5, currency: "divine" },
    goal: "dps",
    allowedSlots: ["ring1"],
    league: "Mirage",
    candidates: [item],
  });
  const job: DurableOptimizationJob = {
    version: 1,
    id: "00000000-0000-4000-8000-000000000001",
    clientId: "browser-client-0001",
    state: "completed",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    payload,
    engineResult: {
      engineVersion: "v2.65.0",
      dpsMetric: "CombinedDPS",
      baseline: build.metrics,
      results: [{
        id: "0:ring1:candidate",
        metrics: { ...build.metrics, totalDps: build.metrics.totalDps + 100_000 },
      }],
    },
  };

  const result = await finalizeOptimizationJob(job);
  expect(result.evaluatedCandidates).toBe(1);
  expect(result.candidateEvaluations[0]).toMatchObject({ verdict: "upgrade", qualified: false });
  expect(result.candidateEvaluations[0].rejectionReasons.join(" ")).toMatch(/above your 5 divine budget/i);
  expect(result.recommendations).toHaveLength(0);
});

describe("OptimizationJobService", () => {
  it("returns the same unfinished job for a second submission from one browser", async () => {
    vi.stubEnv("POB_ASYNC_QUEUE_PREFIX", "test");
    const redis = new MemoryQueueRedis();
    const service = new OptimizationJobService(redis);
    const build = { ...structuredClone(mockBuild), sourceXml: "<PathOfBuilding></PathOfBuilding>" };
    const payload = createDurableOptimizationPayload({
      build,
      budget: { amount: 5, currency: "divine" },
      goal: "balanced",
      allowedSlots: ["ring1"],
      league: "Mirage",
      candidates: [candidate()],
    });
    const first = await service.enqueue(payload, "browser-client-0001");
    const second = await service.enqueue(payload, "browser-client-0001");
    expect(first.reused).toBe(false);
    expect(second.reused).toBe(true);
    expect(second.job.id).toBe(first.job.id);
    await expect(service.publicStatus(first.job)).resolves.toMatchObject({ state: "queued", position: 1, queued: 1 });
  });
});

describe.each([["status", GET], ["cancel", DELETE]] as const)("job %s", (operation, handler) => {
  const job = completedJob();
  const call = (clientId: string) => handler(new Request("http://localhost/status", {
    method: operation === "status" ? "GET" : "DELETE",
    headers: { "x-poe-client-id": clientId },
  }), { params: Promise.resolve({ jobId: job.id }) });

  it("does not expose provider diagnostics in the response or log", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://queue.invalid");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fixture");
    vi.stubGlobal("fetch", async () => Response.json({ error: "synthetic-provider-detail" }, { status: 503 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = await call(job.clientId);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "The optimization queue is temporarily unavailable. Please try again later." });
    expect(warn.mock.calls).toEqual([["optimization_queue_unavailable", { operation }]]);
  });

  it("rejects malformed and unrelated client identities", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://queue.invalid");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fixture");
    const read = vi.fn(async () => Response.json({ result: JSON.stringify(job) }));
    vi.stubGlobal("fetch", read);
    expect((await call("invalid")).status).toBe(400);
    expect(read).not.toHaveBeenCalled();
    expect((await call("browser-client-0002")).status).toBe(404);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
