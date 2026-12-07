import assert from "node:assert/strict";
import { copyFile, lstat, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

async function fixture(t) {
  const checkout = await mkdtemp(path.join(os.tmpdir(), "rooz-preview-"));
  t.after(() => rm(checkout, { recursive: true, force: true }));
  const modulePath = path.join(checkout, "scripts", "connector-preview", "session-paths.mjs");
  await mkdir(path.dirname(modulePath), { recursive: true });
  await copyFile(new URL("../scripts/connector-preview/session-paths.mjs", import.meta.url), modulePath);
  return { checkout, ...await import(pathToFileURL(modulePath).href) };
}

test("preview accepts only its own checkout and designated grants file", async (t) => {
  const { checkout, previewPaths, preparePreviewRoot, readPreviewGrants } = await fixture(t);
  const paths = previewPaths([]);
  assert.deepEqual(previewPaths([checkout, paths.grantsFile]), paths);
  assert.throws(() => previewPaths([path.dirname(checkout), paths.grantsFile]), /Use this checkout/);
  assert.throws(() => previewPaths([checkout, path.join(checkout, "other.json")]), /Use this checkout/);
  assert.throws(() => previewPaths([checkout]), /Use this checkout/);
  await preparePreviewRoot(paths);
  await preparePreviewRoot(paths);
  assert((await lstat(paths.root)).isDirectory());
  const grants = [{ connectorId: "test", actionName: "read", readOnly: true }];
  await writeFile(paths.grantsFile, JSON.stringify(grants), { mode: 0o600 });
  assert.deepEqual(await readPreviewGrants(paths), grants);
});

test("preview rejects symlinked runtime paths and grants", { skip: process.platform === "win32" }, async (t) => {
  const { checkout, previewPaths, preparePreviewRoot, readPreviewGrants } = await fixture(t);
  const paths = previewPaths([]);
  const alternate = path.join(checkout, "alternate");
  await mkdir(alternate);
  await symlink(alternate, paths.runtime, "dir");
  await assert.rejects(preparePreviewRoot(paths), /must not be symbolic links/);
  await rm(paths.runtime);
  await mkdir(paths.runtime);
  await symlink(alternate, paths.root, "dir");
  await assert.rejects(preparePreviewRoot(paths), /must not be symbolic links/);
  await rm(paths.root);
  await preparePreviewRoot(paths);
  const otherFile = path.join(alternate, "fixture.json");
  await writeFile(otherFile, "[]");
  await symlink(otherFile, paths.grantsFile, "file");
  await assert.rejects(readPreviewGrants(paths));
});
