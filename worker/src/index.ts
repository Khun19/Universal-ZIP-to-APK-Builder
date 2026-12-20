import { Worker } from "bullmq";
import { buildQueue, BUILD_QUEUE_NAME, redisConnection, type BuildJobPayload } from "@workspace/build-queue";
import { appendBuildLog, getBuild, updateBuild } from "@workspace/db/repository";

const worker = new Worker<BuildJobPayload>(BUILD_QUEUE_NAME, async (job) => {
  const payload = job.data;
  const existing = await getBuild(payload.buildId);
  if (!existing) throw new Error("Build record does not exist");

  const reason =
    "RZ_SANDBOX_UNAVAILABLE: legacy Docker worker is disabled; " +
    "no verified Trusted Sandbox Supervisor owns this execution path.";

  await updateBuild(payload.buildId, {
    status: "FAILED",
    progress: 100,
    error: reason,
  });
  await appendBuildLog(payload.buildId, reason);

  const error = new Error(reason) as Error & { code: string };
  error.name = "SandboxUnavailableError";
  error.code = "RZ_SANDBOX_UNAVAILABLE";
  throw error;
}, { connection: redisConnection(), concurrency: Number(process.env.BUILD_CONCURRENCY ?? 1) });

worker.on("ready", () => console.info(`Build worker listening on ${BUILD_QUEUE_NAME}`));
worker.on("failed", (job, error) => console.error(`Build ${job?.id ?? "unknown"} failed`, error));
process.on("SIGTERM", async () => {
  await worker.close();
  const queue = buildQueue();
  await queue.close();
  process.exit(0);
});
