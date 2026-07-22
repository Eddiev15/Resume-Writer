import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "fs/promises";
import os from "os";
import path from "path";
import JSZip from "jszip";
import {
  applicationsRoot,
  dataPath,
  dataRoot,
  ensureDataDirs,
} from "./paths";

const BACKUP_VERSION = 1;

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function walkFiles(dir: string): Promise<string[]> {
  if (!(await exists(dir))) return [];
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walkFiles(full)));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function toPosix(rel: string): string {
  return rel.split(path.sep).join("/");
}

export async function createBackupZip(): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  await ensureDataDirs();
  const zip = new JSZip();
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");

  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        version: BACKUP_VERSION,
        createdAt: new Date().toISOString(),
        app: "resume-tailor",
      },
      null,
      2,
    ),
  );

  const dataRootDir = dataRoot();
  const dataFiles = await walkFiles(dataRootDir);
  for (const file of dataFiles) {
    const rel = path.relative(dataRootDir, file);
    // skip layout preview temp pdfs if any
    if (rel.startsWith("_preview_") || rel.includes(`${path.sep}_preview_`)) {
      continue;
    }
    const buf = await readFile(file);
    zip.file(`data/${toPosix(rel)}`, buf);
  }

  const appsRoot = applicationsRoot();
  const appFiles = await walkFiles(appsRoot);
  for (const file of appFiles) {
    const rel = path.relative(appsRoot, file);
    const buf = await readFile(file);
    zip.file(`applications/${toPosix(rel)}`, buf);
  }

  const buffer = Buffer.from(
    await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    }),
  );

  return {
    buffer,
    filename: `resume-tailor-backup-${stamp}.zip`,
  };
}

async function replaceDirContents(
  targetDir: string,
  sourceDir: string,
): Promise<void> {
  await mkdir(targetDir, { recursive: true });
  // Remove existing children
  const existing = await readdir(targetDir).catch(() => [] as string[]);
  for (const name of existing) {
    await rm(path.join(targetDir, name), { recursive: true, force: true });
  }
  if (!(await exists(sourceDir))) return;
  const entries = await readdir(sourceDir);
  for (const name of entries) {
    await cp(path.join(sourceDir, name), path.join(targetDir, name), {
      recursive: true,
      force: true,
    });
  }
}

export async function restoreBackupZip(zipBuffer: Buffer): Promise<{
  dataFiles: number;
  applicationFiles: number;
}> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const names = Object.keys(zip.files);
  if (names.length === 0) {
    throw new Error("Backup zip is empty.");
  }

  const hasData = names.some((n) => n.startsWith("data/"));
  const hasApps = names.some((n) => n.startsWith("applications/"));
  if (!hasData && !hasApps) {
    throw new Error(
      "Invalid backup: expected data/ and/or applications/ folders inside the zip.",
    );
  }

  const tmp = await mkdtemp(path.join(os.tmpdir(), "resume-tailor-restore-"));
  try {
    let dataFiles = 0;
    let applicationFiles = 0;

    for (const name of names) {
      const entry = zip.files[name]!;
      if (entry.dir) continue;
      if (name === "manifest.json") continue;

      const dest = path.join(tmp, name);
      await mkdir(path.dirname(dest), { recursive: true });
      const content = await entry.async("nodebuffer");
      await writeFile(dest, content);
      if (name.startsWith("data/")) dataFiles += 1;
      if (name.startsWith("applications/")) applicationFiles += 1;
    }

    await ensureDataDirs();

    if (hasData) {
      // Swap data root carefully: write into staging under parent then rename key subtrees
      const stagingData = path.join(tmp, "data");
      const target = dataRoot();
      await mkdir(target, { recursive: true });

      // Preserve structure: replace known durable subtrees + top-level files
      for (const name of await readdir(stagingData)) {
        const from = path.join(stagingData, name);
        const to = path.join(target, name);
        const info = await stat(from);
        if (info.isDirectory()) {
          await replaceDirContents(to, from);
        } else {
          const tmpFile = `${to}.restoring`;
          await cp(from, tmpFile, { force: true });
          await rename(tmpFile, to);
        }
      }
    }

    if (hasApps) {
      await replaceDirContents(
        applicationsRoot(),
        path.join(tmp, "applications"),
      );
    }

    return { dataFiles, applicationFiles };
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function durableMemorySummary(): Promise<{
  dataDir: string;
  applicationsDir: string;
  uploadCount: number;
  applicationCount: number;
}> {
  await ensureDataDirs();
  const uploads = await readdir(dataPath("uploads")).catch(() => []);
  const apps = await readdir(applicationsRoot()).catch(() => []);
  return {
    dataDir: dataRoot(),
    applicationsDir: applicationsRoot(),
    uploadCount: uploads.filter((f) => f !== ".gitkeep" && f !== ".gitignore")
      .length,
    applicationCount: apps.length,
  };
}
