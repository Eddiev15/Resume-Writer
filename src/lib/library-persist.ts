import { mkdir, writeFile } from "fs/promises";
import { loadAssetLibrary, type AssetLibrary } from "./assets";
import { dataPath } from "./paths";
import {
  BulletAssetSchema,
  CoverLetterBlockSchema,
  ProfileSchema,
  RoleSchema,
  SkillGroupSchema,
  SummaryAssetSchema,
  type BulletAsset,
  type CoverLetterBlock,
  type Profile,
  type Role,
  type SkillGroup,
  type SummaryAsset,
} from "./types";

function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const map = new Map(existing.map((item) => [item.id, item]));
  for (const item of incoming) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await mkdir(dataPath("assets"), { recursive: true });
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export async function saveProfile(profile: Profile): Promise<void> {
  const parsed = ProfileSchema.parse(profile);
  await writeFile(
    dataPath("profile.json"),
    `${JSON.stringify(parsed, null, 2)}\n`,
    "utf8",
  );
}

export async function saveAssetLibrary(library: AssetLibrary): Promise<void> {
  await writeJson(dataPath("assets", "experience.json"), library.roles);
  await writeJson(dataPath("assets", "bullets.json"), library.bullets);
  await writeJson(dataPath("assets", "summaries.json"), library.summaries);
  await writeJson(dataPath("assets", "skills.json"), library.skills);
  await writeJson(
    dataPath("assets", "cover-letter-blocks.json"),
    library.coverLetterBlocks,
  );
}

export type AssetUpsert = {
  roles?: Role[];
  bullets?: BulletAsset[];
  summaries?: SummaryAsset[];
  skills?: SkillGroup[];
  coverLetterBlocks?: CoverLetterBlock[];
  replace?: boolean;
};

export async function upsertAssets(input: AssetUpsert): Promise<AssetLibrary> {
  const existing = await loadAssetLibrary();
  const replace = Boolean(input.replace);

  const roles = input.roles
    ? replace
      ? input.roles.map((r) => RoleSchema.parse(r))
      : mergeById(existing.roles, input.roles.map((r) => RoleSchema.parse(r)))
    : existing.roles;

  const bullets = input.bullets
    ? replace
      ? input.bullets.map((b) => BulletAssetSchema.parse(b))
      : mergeById(
          existing.bullets,
          input.bullets.map((b) => BulletAssetSchema.parse(b)),
        )
    : existing.bullets;

  const summaries = input.summaries
    ? replace
      ? input.summaries.map((s) => SummaryAssetSchema.parse(s))
      : mergeById(
          existing.summaries,
          input.summaries.map((s) => SummaryAssetSchema.parse(s)),
        )
    : existing.summaries;

  const skills = input.skills
    ? replace
      ? input.skills.map((s) => SkillGroupSchema.parse(s))
      : mergeById(
          existing.skills,
          input.skills.map((s) => SkillGroupSchema.parse(s)),
        )
    : existing.skills;

  const coverLetterBlocks = input.coverLetterBlocks
    ? replace
      ? input.coverLetterBlocks.map((b) => CoverLetterBlockSchema.parse(b))
      : mergeById(
          existing.coverLetterBlocks,
          input.coverLetterBlocks.map((b) => CoverLetterBlockSchema.parse(b)),
        )
    : existing.coverLetterBlocks;

  const next: AssetLibrary = {
    roles,
    bullets,
    summaries,
    skills,
    coverLetterBlocks,
  };
  await saveAssetLibrary(next);
  return next;
}
