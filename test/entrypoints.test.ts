import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

test("importing the library leaves process handlers alone and reports errors to its caller", async t => {
    const previousListeners = {
        exception: process.listeners("uncaughtException"),
        rejection: process.listeners("unhandledRejection"),
    };
    const previousExitCode = process.exitCode;
    const { importFromConfig } = await import("../src/index.ts");
    assert.deepEqual(process.listeners("uncaughtException"), previousListeners.exception);
    assert.deepEqual(process.listeners("unhandledRejection"), previousListeners.rejection);

    const dir = mkdtempSync(join(tmpdir(), "importer-library-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    await assert.rejects(
        importFromConfig({ configPath: join(dir, "missing.json") }),
        { code: "ENOENT" },
    );
    assert.equal(process.exitCode, previousExitCode);
});

test("the CLI handles help, invalid arguments, and import failures", t => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "importer-cli-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });

    const help = run("--help");
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /--config-json-path/);

    const invalid = run("--resolve-pending=invalid");
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.match(invalid.stderr, /Allowed choices are applied, retry/);

    const failed = run("--config-json-path", join(dir, "missing.json"));
    assert.equal(failed.status, 1, failed.stderr);
    assert.match(stripVTControlCharacters(failed.stderr), /\bERROR\b.*ENOENT/);
    assert.ok(failed.stderr.includes("\u001b["));
    const fileLog = readFileSync(join(dir, "music-importer.log"), "utf8");
    assert.match(fileLog, /\bERROR\b.*ENOENT/);
    assert.ok(!fileLog.includes("\u001b["));
    assert.ok(!fileLog.trimStart().startsWith("{"));
});


test("library imports are silent by default and send logs to an injected logger", t => {
    const dir = mkdtempSync(join(tmpdir(), "importer-logger-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "songs.txt"), "Bad line\nArtist - Song\n");
    writeFileSync(join(dir, "config.json"), JSON.stringify({
        songsPath: "songs.txt",
        provider: { apple: { credentials: { userToken: "test", mediaUserToken: "test" } } },
    }));
    const moduleUrl = new URL("../src/index.ts", import.meta.url);
    const run = spawnSync(process.execPath, ["--input-type=module", "--eval", `
        import { strict as assert } from "node:assert";
        import { FsCacher, RamCacher, importFromConfig } from ${JSON.stringify(moduleUrl.href)};
        const options = { configPath: "config.json", lookupDelayMs: 0 };
        globalThis.fetch = async () => Response.json({ results: {} });
        assert.equal(typeof FsCacher, "function");
        await importFromConfig(options);
        const cacher = new RamCacher();
        const messages = [];
        const add = message => messages.push(message);
        await importFromConfig({ ...options, cacher }, { debug: add, info: add, warn: add, error: add });
        assert.equal(cacher.getSnapshot().search.nextSearchIndex, 1);
        assert.ok(messages.some(message => message.includes("Skipping line 1")));
        assert.ok(messages.some(message => message.includes("Starting playlist import")));
        assert.ok(messages.some(message => message.includes("HTTP 200")));
    `], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr, "");
    assert.ok(!existsSync(join(dir, "music-importer.log")));
    assert.ok(!existsSync(join(dir, "tmp")));
});


test("the CLI uses a disk cache for new and resumed imports", t => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "importer-cli-cache-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "songs.txt"), "");
    const config = {
        songsPath: "songs.txt",
        provider: { apple: { credentials: { userToken: "test", mediaUserToken: "test" } } },
    };
    writeFileSync(join(dir, "config.json"), JSON.stringify(config));
    const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
    const started = run();
    assert.equal(started.status, 0, started.stderr);
    const folders = readdirSync(join(dir, "tmp"));
    assert.equal(folders.length, 1);

    mkdirSync(join(dir, "saved"));
    writeFileSync(join(dir, "config.json"), JSON.stringify({ ...config, previousOutputInfo: { dir: "saved" } }));
    const resumed = run();
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.ok(stripVTControlCharacters(resumed.stderr).includes(join(dir, "saved")));
    assert.deepEqual(readdirSync(join(dir, "tmp")), folders);
});


test("the CLI saves searched tracks on an API error without writing during the import", t => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "importer-cli-save-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "songs.txt"), "Artist - First\nArtist - Second\n");
    writeFileSync(join(dir, "config.json"), JSON.stringify({
        songsPath: "songs.txt",
        provider: { apple: { credentials: { userToken: "test", mediaUserToken: "test" } } },
    }));
    const mock = `
        import { existsSync, readFileSync } from "node:fs";
        import { join } from "node:path";
        const resumeIndex = process.argv.indexOf("--resume");
        const resumeDir = resumeIndex === -1 ? undefined : process.argv[resumeIndex + 1];
        let calls = 0;
        globalThis.fetch = async (url) => {
            const term = new URL(url).searchParams.get("term");
            if (resumeDir) {
                if (term !== "Artist Second") throw new Error("Repeated a search during resume");
                const saved = JSON.parse(readFileSync(join(resumeDir, "state.json"), "utf8"));
                if (saved.search.trackIdsInOrder.length !== 1 || saved.search.trackIdsInOrder[0] !== "first") throw new Error("Changed the cache during import");
                return new Response(null, { status: 503 });
            }
            if (existsSync("tmp")) throw new Error("Created a disk cache during import");
            if (++calls === 1) {
                return Response.json({ results: { songs: { data: [{ id: "first" }] } } });
            }
            return new Response(null, { status: 503 });
        };
    `;
    const run = (...args: string[]) => spawnSync(process.execPath, [
        "--import", "data:text/javascript," + encodeURIComponent(mock), cli, ...args,
    ], { cwd: dir, encoding: "utf8" });
    const failed = run();
    assert.equal(failed.status, 1, failed.stderr);
    assert.match(stripVTControlCharacters(failed.stderr), /failed \(HTTP 503\)/);
    const [folder] = readdirSync(join(dir, "tmp"));
    const cacheDir = join(dir, "tmp", folder);
    const saved = JSON.parse(readFileSync(join(cacheDir, "state.json"), "utf8"));
    assert.deepEqual(saved.search.trackIdsInOrder, ["first"]);
    assert.deepEqual(saved.search.tracksById, { first: { title: "First", artist: "Artist" } });

    const resumed = run("--resume", cacheDir);
    assert.equal(resumed.status, 1, resumed.stderr);
    assert.match(stripVTControlCharacters(resumed.stderr), /failed \(HTTP 503\)/);
    assert.deepEqual(readdirSync(join(dir, "tmp")), [folder]);
    assert.deepEqual(JSON.parse(readFileSync(join(cacheDir, "state.json"), "utf8")).search.trackIdsInOrder, ["first"]);
});

test("the CLI accepts separate recovery flags for creation and track batches", t => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "importer-cli-recovery-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "songs.txt"), "");
    writeFileSync(join(dir, "config.json"), JSON.stringify({
        songsPath: "songs.txt",
        provider: { apple: { credentials: { userToken: "test", mediaUserToken: "test" } } },
    }));
    const stateFile = join(dir, "state.json");
    const run = (flag: string) => spawnSync(process.execPath, [cli, "--resume=.", flag], { cwd: dir, encoding: "utf8" });
    const base = { version: 5, search: { nextSearchIndex: 0, trackIdsInOrder: [], tracksById: {} } };
    writeFileSync(stateFile, JSON.stringify({
        ...base,
        playlist: { kind: "creation-unconfirmed", requestedName: "Imported" },
    }));

    const creation = run("--created-playlist-id=existing");
    assert.equal(creation.status, 0, creation.stderr);
    const confirmed = JSON.parse(readFileSync(stateFile, "utf8"));
    assert.deepEqual(confirmed.playlist, { kind: "selected", playlist: { id: "existing", name: "Imported" }, confirmedTrackCount: 0 });

    writeFileSync(stateFile, JSON.stringify({
        ...base,
        search: { ...base.search, trackIdsInOrder: ["track"] },
        playlist: { ...confirmed.playlist, kind: "append-unconfirmed", endExclusive: 1 },
    }));

    const batch = run("--resolve-track-batch=confirm-added");
    assert.equal(batch.status, 0, batch.stderr);
    assert.deepEqual(JSON.parse(readFileSync(stateFile, "utf8")).playlist, {
        kind: "selected", playlist: confirmed.playlist.playlist, confirmedTrackCount: 1,
    });
});
