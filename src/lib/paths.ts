import path from "path";

export function projectRoot(): string {
  return process.cwd();
}

export function dataPath(...parts: string[]): string {
  return path.join(projectRoot(), "data", ...parts);
}

export function templatesPath(...parts: string[]): string {
  return path.join(projectRoot(), "templates", ...parts);
}

export function applicationsPath(...parts: string[]): string {
  const base =
    process.env.APPLICATIONS_DIR?.trim() ||
    path.join(projectRoot(), "applications");
  return path.join(base, ...parts);
}
