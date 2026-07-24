/**
 * Runtime check: disk-backed generate sessions survive memory clear,
 * and "running" sessions from another process boot are orphaned.
 */
import {
  __processBootIdForTests,
  __resetGenerateSessionsMemoryForTests,
  applyTraceProgress,
  completeGenerateSession,
  createGenerateSession,
  failGenerateSession,
  getGenerateSession,
} from "../src/lib/agent/sessions";
import { applicationsPath } from "../src/lib/paths";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  const a = createGenerateSession();
  assert(a.status === "running", "created running");
  assert(a.processBootId === __processBootIdForTests(), "boot id set");

  const file = path.join(
    applicationsPath("generate-runs"),
    `${a.id.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`,
  );
  assert(existsSync(file), `persisted file missing: ${file}`);

  applyTraceProgress(a.id, {
    steps: [
      {
        id: "ingestRole",
        label: "Ingest role",
        status: "done",
      },
      {
        id: "buildJobProfile",
        label: "Build job profile",
        status: "running",
      },
    ],
    flags: [],
  } as never);

  __resetGenerateSessionsMemoryForTests();
  const reloaded = getGenerateSession(a.id);
  assert(reloaded, "reload from disk");
  assert(reloaded.status === "running", "still running after memory clear");
  assert(reloaded.percent > 0, "progress restored");
  assert(
    reloaded.currentLabel === "Build job profile",
    `label=${reloaded.currentLabel}`,
  );

  // Simulate another process writing a running session, then this process loads it.
  const foreignId = `gen_foreign_test_${Date.now().toString(36)}`;
  const runsDir = applicationsPath("generate-runs");
  mkdirSync(runsDir, { recursive: true });
  const foreignFile = path.join(runsDir, `${foreignId}.json`);
  writeFileSync(
    foreignFile,
    JSON.stringify({
      id: foreignId,
      status: "running",
      steps: [],
      percent: 40,
      currentLabel: "Halfway",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      processBootId: "boot_other_process",
    }),
    "utf8",
  );
  __resetGenerateSessionsMemoryForTests();
  const orphan = getGenerateSession(foreignId);
  assert(orphan, "foreign session loaded");
  assert(orphan.status === "error", `expected orphan error, got ${orphan.status}`);
  assert(
    orphan.error?.includes("Server restarted"),
    `unexpected error: ${orphan.error}`,
  );
  const orphanDisk = JSON.parse(readFileSync(foreignFile, "utf8")) as {
    status: string;
  };
  assert(orphanDisk.status === "error", "orphan persisted as error");

  // Completed session recovers draft after memory clear.
  const b = createGenerateSession();
  completeGenerateSession(b.id, {
    draft: {
      id: "app_verify_durability",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      company: "Acme",
      roleTitle: "PM",
      postingText: "x".repeat(50),
      summary: { blockId: "s1", text: "Summary", approved: false },
      skills: [],
      experience: [],
      coverLetter: [],
      approved: false,
    } as never,
    mode: "agent",
  });
  __resetGenerateSessionsMemoryForTests();
  const done = getGenerateSession(b.id);
  assert(done?.status === "done", "done survives");
  assert(done?.draft?.id === "app_verify_durability", "draft survives");

  failGenerateSession(a.id, "boom");
  __resetGenerateSessionsMemoryForTests();
  assert(getGenerateSession(a.id)?.status === "error", "error survives");

  console.log("OK generate session durability checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
