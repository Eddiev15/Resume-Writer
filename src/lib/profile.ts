import { readFile } from "fs/promises";
import { dataPath } from "./paths";
import { ProfileSchema, type Profile } from "./types";

export async function loadProfile(): Promise<Profile> {
  const raw = await readFile(dataPath("profile.json"), "utf8");
  return ProfileSchema.parse(JSON.parse(raw));
}
