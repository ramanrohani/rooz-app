import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, copyFile, lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { preparePreviewRoot, previewPaths, readPreviewGrants } from "../scripts/connector-preview/session-paths.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";

async function fixture(t) {
  const checkout = await mkdtemp(path.join(os.tmpdir(), "rooz-preview-"));
  t.after(() => rm(checkout, { recursive: true, force: true }));
  const modulePath = path.join(checkout, "scripts", "connector-preview", "session-paths.mjs");
  await mkdir(path.dirname(modulePath), { recursive: true });
  await copyFile(new URL("../scripts/connector-preview/session-paths.mjs", import.meta.url), modulePath);
  const checkoutPaths = await import(pathToFileURL(modulePath).href);
  return { checkout, previewPaths: checkoutPaths.previewPaths };
}

test("preview accepts only its own checkout and designated grants file", async (t) => {
  const { checkout, previewPaths } = await fixture(t);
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
  const { checkout, previewPaths } = await fixture(t);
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

test("Sites starts and stops preview with its documented grants file", { timeout: 10000 }, async (t) => {
  const { checkout } = await fixture(t);
  const project = fileURLToPath(new URL("../", import.meta.url));
  const grantsFile = path.join(checkout, ".sites-runtime", "connector-grants.json");
  const callerPaths = previewPaths([project, path.join(project, ".sites-runtime", "connector-grants.json")]);
  assert.equal(callerPaths.grantsFile, path.join(project, ".sites-runtime", "connector-grants.json"));
  assert.deepEqual(previewPaths([project, previewPaths([]).grantsFile]), previewPaths([]));
  assert.throws(() => previewPaths([project]), /Use this checkout/);
  await cp(path.join(project, "scripts/connector-preview"), path.join(checkout, "scripts/connector-preview"), { recursive: true });
  await symlink(path.join(project, "node_modules"), path.join(checkout, "node_modules"), "junction");
  await mkdir(path.dirname(grantsFile), { mode: 0o700 });
  await writeFile(grantsFile, "[]", { mode: 0o600 });
  const child = spawn(process.execPath, [path.join(checkout, "scripts/connector-preview/connector-preview-session.mjs"), checkout, grantsFile], { cwd: os.tmpdir(), stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const exit = once(child, "exit");
  const messages = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  assert.equal(JSON.parse((await messages.next()).value).method, "ready");
  const root = path.join(checkout, ".sites-runtime/connector-preview");
  const descriptor = path.join(root, "session.json");
  const { id } = JSON.parse(await readFile(descriptor, "utf8"));
  assert((await lstat(path.join(root, id))).isDirectory());
  child.stdin.end('{"jsonrpc":"2.0","method":"stop"}\n');
  assert.equal(JSON.parse((await messages.next()).value).method, "closed");
  assert.deepEqual(await exit, [0, null]);
  await assert.rejects(lstat(descriptor), { code: "ENOENT" });
  await assert.rejects(lstat(path.join(root, id)), { code: "ENOENT" });
});
