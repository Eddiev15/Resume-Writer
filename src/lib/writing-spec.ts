import { readFile } from "fs/promises";
import { dataPath } from "./paths";

export async function loadWritingSpec(): Promise<string> {
  return readFile(dataPath("writing-spec.md"), "utf8");
}
