import { mkdir } from "fs/promises";
import path from "path";

export function projectRoot(): string {
  return process.cwd();
}

/** Root for profile, assets, corpus, layout, uploads, writing-spec. */
export function dataRoot(): string {
  const fromEnv = process.env.DATA_DIR?.trim();
  if (fromEnv) {
    return path.isAbsolute(fromEnv)
      ? fromEnv
      : path.join(projectRoot(), fromEnv);
  }
  return path.join(projectRoot(), "data");
}

export function dataPath(...parts: string[]): string {
  return path.join(dataRoot(), ...parts);
}

export function templatesPath(...parts: string[]): string {
  return path.join(projectRoot(), "templates", ...parts);
}

/** Root for application drafts + exported PDFs (local default: ./applications). */
export function applicationsRoot(): string {
  const fromEnv = process.env.APPLICATIONS_DIR?.trim();
  if (fromEnv) {
    return path.isAbsolute(fromEnv)
      ? fromEnv
      : path.join(projectRoot(), fromEnv);
  }
  return path.join(projectRoot(), "applications");
}

export function applicationsPath(...parts: string[]): string {
  return path.join(applicationsRoot(), ...parts);
}

/** Ensure durable data directories exist so writes never fail after a fresh clone. */
export async function ensureDataDirs(): Promise<void> {
  await Promise.all([
    mkdir(dataPath("assets"), { recursive: true }),
    mkdir(dataPath("context"), { recursive: true }),
    mkdir(dataPath("layout"), { recursive: true }),
    mkdir(dataPath("uploads"), { recursive: true }),
    mkdir(applicationsRoot(), { recursive: true }),
    mkdir(applicationsPath("generate-runs"), { recursive: true }),
  ]);
}
