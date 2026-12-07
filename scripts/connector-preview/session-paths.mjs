import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../../", import.meta.url));
const runtime = path.join(project, ".sites-runtime");
const root = path.join(runtime, "connector-preview");
const callerGrantsFile = path.join(runtime, "connector-grants.json");
const grantsFile = path.join(root, "grants.json");

// CLI arguments are compatibility assertions only. No CLI-supplied path is
// returned to the session or used for filesystem access.
export function previewPaths(positionals) {
  if (
    positionals.length !== 0 &&
    (positionals.length !== 2 ||
      !path.isAbsolute(positionals[0]) ||
      !path.isAbsolute(positionals[1]) ||
      path.resolve(positionals[0]) !== path.resolve(project) ||
      ![grantsFile, callerGrantsFile].includes(path.resolve(positionals[1])))
  ) {
    throw new Error("Use this checkout and a designated grants file under .sites-runtime.");
  }
  return { runtime, root, grantsFile: positionals.length && path.resolve(positionals[1]) === callerGrantsFile ? callerGrantsFile : grantsFile };
}

export async function preparePreviewRoot(paths) {
  for (const directory of [paths.runtime, paths.root]) {
    try {
      await mkdir(directory, { mode: 0o700 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    if (!(await lstat(directory)).isDirectory()) {
      throw new Error("Connector preview runtime directories must not be symbolic links.");
    }
  }
}

export async function readPreviewGrants(paths) {
  const handle = await open(
    paths.grantsFile,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    if (!(await handle.stat()).isFile() || !(await lstat(paths.grantsFile)).isFile()) {
      throw new Error("Connector preview grants must be a regular file.");
    }
    return JSON.parse(await handle.readFile("utf8"));
  } finally {
    await handle.close();
  }
}
