import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { FsCacher, RamCacher } from "../src/cache/index.ts";
import { importPlaylist } from "../src/import-playlist.ts";
import type { ImportOptions } from "../src/import-playlist.ts";
import { ProviderWriteRejectedError } from "../src/music-provider/index.ts";

const originalDir = process.cwd();
const cwd = mkdtempSync(join(tmpdir(), "apple-importer-test-"));

before(() => {
    process.chdir(cwd);
});
after(() => {
    process.chdir(originalDir);
    rmSync(cwd, { recursive: true, force: true });
});

function mockImport(count: number) {
    const lookupCalls: string[] = [];
    const appendCalls: { id: string; tracks: readonly string[] }[] = [];
    const createCalls: string[] = [];
    const faults = {
        lookup: (_: string) => {},
        append: (_: readonly string[]) => {},
        create: () => {},
    };
    const options = {
        tracks: Array.from({ length: count }, (_, index) => ({ title: String(index), artist: "Artist" })),
        cacher: new FsCacher(),
        playlist: { name: "Imported" },
        provider: {
            async findTrack(track) {
                lookupCalls.push(track.title);
                faults.lookup(track.title);
                return { id: track.title, track };
            },
            async createPlaylist(name) {
                createCalls.push(name);
                faults.create();
                return { id: "created", name };
            },
            async addTracksToPlaylist(id, tracks) {
                appendCalls.push({ id, tracks });
                faults.append(tracks);
            },
        },
    } satisfies ImportOptions;
    return { options, lookupCalls, appendCalls, createCalls, faults };
}

async function failedRun(options: ImportOptions & { cacher: FsCacher }, error: RegExp): Promise<string> {
    await assert.rejects(importPlaylist(options), error);
    return options.cacher.folderPath;
}

test("resume reuses searches saved before a network error", async () => {
    const { options, lookupCalls, appendCalls, faults } = mockImport(3);
    faults.lookup = id => {
        if (id === "1") throw new Error("search disconnected");
    };
    const resumeDir = await failedRun(options, /search disconnected/);
    const noFaults = mockImport(3);
    const summary = await importPlaylist({ ...options, provider: noFaults.options.provider, cacher: new FsCacher(resumeDir) });
    assert.deepEqual(lookupCalls, ["0", "1"]);
    assert.deepEqual(noFaults.lookupCalls, ["1", "2"]);
    assert.deepEqual(appendCalls, []);
    assert.deepEqual(noFaults.appendCalls[0].tracks, ["0", "1", "2"]);
    assert.equal(summary.added, 3);
});

test("resume reuses the playlist and skips batches already applied", async () => {
    const { options, appendCalls, createCalls, lookupCalls, faults } = mockImport(101);
    faults.append = ids => {
        if (ids.length === 1) throw new ProviderWriteRejectedError("Too many requests");
    };
    const resumeDir = await failedRun(options, /Too many requests/);
    faults.append = () => {};
    const resumed = new FsCacher(resumeDir);
    assert.equal((await importPlaylist({ ...options, cacher: resumed })).added, 101);
    await importPlaylist({ ...options, cacher: new FsCacher(resumeDir) });
    assert.deepEqual(createCalls, ["Imported"]);
    assert.equal(lookupCalls.length, 101);
    assert.deepEqual(appendCalls.map(call => [call.id, call.tracks.length]), [
        ["created", 100], ["created", 1], ["created", 1],
    ]);
});

test("an unconfirmed append never repeats without an explicit decision", async () => {
    const { options, appendCalls, faults } = mockImport(101);
    faults.append = ids => {
        if (ids.length === 100) throw new Error("connection reset after writing");
    };
    const resumeDir = await failedRun(options, /unknown outcome/);
    const resumed = new FsCacher(resumeDir);
    assert.deepEqual(resumed.getSnapshot().playlist, { id: "created", name: "Imported" });
    assert.deepEqual(resumed.getSnapshot().trackAppend, {
        status: "unconfirmed", confirmedTrackCount: 0, endExclusive: 100,
    });
    await assert.rejects(importPlaylist({ ...options, cacher: resumed }), /unknown outcome/);
    assert.equal(appendCalls.length, 1);
    const summary = await importPlaylist({ ...options, cacher: new FsCacher(resumeDir), trackBatchRecovery: "confirm-added" });
    assert.equal(summary.added, 101);
    assert.deepEqual(appendCalls.map(call => call.tracks.length), [100, 1]);
});

test("an unconfirmed playlist creation can be recovered by ID", async () => {
    const { options, appendCalls, createCalls, faults } = mockImport(1);
    faults.create = () => { throw new Error("connection reset"); };
    const resumeDir = await failedRun(options, /Creation.*unknown outcome/);
    const resumed = new FsCacher(resumeDir);
    assert.equal(resumed.getSnapshot().playlist, undefined);
    assert.deepEqual(resumed.getSnapshot().playlistCreation, { status: "unconfirmed", requestedName: "Imported" });
    const result = await importPlaylist({
        ...options,
        cacher: resumed,
        playlistCreationRecovery: { kind: "use-existing", playlistId: "recovered" },
    });
    assert.equal(result.playlistId, "recovered");
    assert.deepEqual(resumed.getSnapshot().playlist, { id: "recovered", name: "Imported" });
    assert.equal(resumed.getSnapshot().playlistCreation, undefined);
    assert.deepEqual(createCalls, ["Imported"]);
    assert.deepEqual(appendCalls, [{ id: "recovered", tracks: ["0"] }]);
});

test("an invalid existing playlist never triggers playlist creation", async () => {
    const { options, createCalls, faults } = mockImport(1);
    faults.append = () => { throw new ProviderWriteRejectedError("Playlist not found"); };
    const resumeDir = await failedRun({ ...options, playlist: { id: "missing" } }, /Playlist not found/);
    assert.deepEqual(createCalls, []);
    faults.append = () => {};
    const result = await importPlaylist({ ...options, cacher: new FsCacher(resumeDir), playlist: { id: "another" } });
    assert.equal(result.playlistId, "missing");
});

test("no matches leave the library unchanged", async () => {
    const { options, createCalls, appendCalls } = mockImport(1);
    const provider = { ...options.provider, findTrack: async () => null };
    assert.equal((await importPlaylist({ ...options, provider })).notFound, 1);
    assert.deepEqual(createCalls, []);
    assert.deepEqual(appendCalls, []);
});

test("resume appends manually added track IDs without repeating the saved prefix", async () => {
    const { options, lookupCalls, appendCalls } = mockImport(1);
    await importPlaylist(options);
    const { folderPath } = options.cacher;
    const file = join(folderPath, "state.json");
    const snapshot = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(snapshot.trackIdsInOrder, ["0"]);
    snapshot.trackIdsInOrder.push("manual");
    writeFileSync(file, JSON.stringify(snapshot));

    const resumed = await importPlaylist({ ...options, tracks: [], cacher: new FsCacher(folderPath) });
    assert.equal(resumed.added, 2);
    assert.deepEqual(lookupCalls, ["0"]);
    assert.deepEqual(appendCalls.map(call => call.tracks), [["0"], ["manual"]]);
});

test("original cache files restore in numeric order and keep the saved playlist", async () => {
    const { options, appendCalls } = mockImport(0);
    writeFileSync(join(options.cacher.folderPath, "found-tracks-10.json"), '["second"]');
    writeFileSync(join(options.cacher.folderPath, "found-tracks-2.json"), '["first"]');
    writeFileSync(join(options.cacher.folderPath, "playlist.txt"), "legacy");

    await assert.rejects(importPlaylist(options), /unknown outcome/);
    await importPlaylist({ ...options, trackBatchRecovery: "retry" });
    assert.deepEqual(appendCalls, [{ id: "legacy", tracks: ["first", "second"] }]);
});

test("state.json migration retains the uploaded prefix and accepts a changed input", async () => {
    const { options, appendCalls } = mockImport(0);
    writeFileSync(join(options.cacher.folderPath, "state.json"), JSON.stringify({
        version: 1, inputHash: "old", nextTrack: 2, added: 1, pending: null,
        trackIds: ["first", "second"], playlistId: "saved",
    }));

    await importPlaylist(options);
    assert.deepEqual(appendCalls, [{ id: "saved", tracks: ["second"] }]);
});


test("resuming with the same RAM cacher skips work already completed", async () => {
    const { options, lookupCalls, appendCalls, createCalls, faults } = mockImport(101);
    const cacher = new RamCacher();
    const inMemory = { ...options, cacher };
    faults.append = ids => {
        if (ids.length === 1) throw new ProviderWriteRejectedError("Try again");
    };
    await assert.rejects(importPlaylist(inMemory), /Try again/);
    const saved = cacher.getSnapshot();
    assert.equal(saved.nextSearchIndex, 101);
    assert.equal(saved.trackAppend.confirmedTrackCount, 100);

    // A snapshot belongs to the caller. Editing it must not change the cache.
    saved.trackIdsInOrder.push("extra");
    saved.trackAppend.confirmedTrackCount = 0;
    faults.append = () => {};
    assert.equal((await importPlaylist(inMemory)).added, 101);
    assert.equal(lookupCalls.length, 101);
    assert.equal(createCalls.length, 1);
    assert.deepEqual(appendCalls.map(call => call.tracks.length), [100, 1, 1]);
});


test("FsCacher takes a detached snapshot and writes each update to disk", () => {
    const ram = new RamCacher();
    const track = { artist: "Artist", title: "First" };
    ram.cacheFoundTracks([{ id: "first", track }], 0);
    ram.cachePlaylist({ id: "playlist", name: "My Imports" });

    const fs = FsCacher.fromCacherSnapshot(ram);
    const file = join(fs.folderPath, "state.json");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(saved.playlist, { id: "playlist", name: "My Imports" });
    assert.deepEqual(saved.tracksById, { first: track });
    assert.deepEqual(saved.trackIdsInOrder, ["first"]);

    ram.cacheFoundTracks([{ id: "ram-only", track }], 1);
    fs.cacheFoundTracks([{ id: "first", track }], 1);
    fs.cacheTrackAppend({ status: "ready", confirmedTrackCount: 1 });
    const reopened = new FsCacher(fs.folderPath).getSnapshot();
    assert.deepEqual(reopened.trackIdsInOrder, ["first", "first"]);
    assert.deepEqual(reopened.tracksById, { first: track });
    assert.equal(reopened.nextSearchIndex, 2);
    assert.equal(reopened.trackAppend.confirmedTrackCount, 1);
    assert.deepEqual(ram.getSnapshot().trackIdsInOrder, ["first", "ram-only"]);
});

test("a failed snapshot replacement leaves the previous saved state intact", () => {
    const fs = new FsCacher();
    fs.cacheFoundTracks([{ id: "first", track: { artist: "Artist", title: "First" } }], 0);
    const obstruction = join(fs.folderPath, "state.json.next");
    mkdirSync(obstruction);
    assert.throws(() => fs.cacheFoundTracks([], 1));
    rmSync(obstruction, { recursive: true });

    const snapshot = new FsCacher(fs.folderPath).getSnapshot();
    assert.equal(snapshot.nextSearchIndex, 1);
    assert.deepEqual(snapshot.trackIdsInOrder, ["first"]);
});

test("caches each search result before searching again and appends after all searches", async () => {
    const cacher = new RamCacher();
    const tracks = ["First", "Missing", "Last"].map(title => ({ title, artist: "Artist" }));
    const calls: string[] = [];

    const result = await importPlaylist({
        tracks,
        cacher,
        playlist: { name: "Imported" },
        provider: {
            async findTrack(track) {
                const snapshot = cacher.getSnapshot();
                assert.equal(snapshot.nextSearchIndex, calls.length);
                assert.deepEqual(snapshot.trackIdsInOrder, calls.length ? ["First"] : []);
                calls.push(track.title);
                return track.title === "Missing" ? null : { id: track.title, track };
            },
            async createPlaylist(name) {
                calls.push("create");
                assert.equal(cacher.getSnapshot().nextSearchIndex, tracks.length);
                return { id: "playlist", name };
            },
            async addTracksToPlaylist(playlistId, trackIds) {
                calls.push("append");
                assert.equal(playlistId, "playlist");
                assert.deepEqual(trackIds, ["First", "Last"]);
                assert.deepEqual(cacher.getSnapshot().trackAppend, { status: "unconfirmed", confirmedTrackCount: 0, endExclusive: 2 });
            },
        },
    });

    assert.deepEqual(calls, ["First", "Missing", "Last", "create", "append"]);
    assert.deepEqual(result, { playlistId: "playlist", added: 2, notFound: 1 });
});


test("a v3 snapshot recovers a playlist creation separately from track appending", async () => {
    const { options, createCalls, appendCalls } = mockImport(1);
    const { cacher } = options;
    writeFileSync(join(cacher.folderPath, "state.json"), JSON.stringify({
        version: 3,
        nextSearchIndex: 1,
        trackIdsInOrder: ["0"],
        tracksById: {},
        playlist: { name: "From old cache" },
        upload: { uploadedTrackCount: 0, pendingWrite: { kind: "create" } },
    }));

    assert.equal(cacher.getSnapshot().playlist, undefined);
    await assert.rejects(importPlaylist(options), /Creation of "From old cache" has an unknown outcome/);
    await importPlaylist({ ...options, playlistCreationRecovery: { kind: "retry" } });
    assert.deepEqual(createCalls, ["From old cache"]);
    assert.deepEqual(appendCalls, [{ id: "created", tracks: ["0"] }]);
    assert.deepEqual(cacher.getSnapshot().playlist, { id: "created", name: "From old cache" });
    assert.equal(cacher.getSnapshot().playlistCreation, undefined);
});

test("track batch recovery requires an unconfirmed batch with a known playlist", async () => {
    const { options, lookupCalls } = mockImport(1);
    const fresh = new RamCacher();
    await assert.rejects(
        importPlaylist({ ...options, cacher: fresh, trackBatchRecovery: "retry" }),
        /There is no unconfirmed track batch to recover/,
    );

    const invalid = new RamCacher({
        ...fresh.getSnapshot(),
        trackIdsInOrder: ["0"],
        trackAppend: { status: "unconfirmed", confirmedTrackCount: 0, endExclusive: 1 },
    });
    await assert.rejects(
        importPlaylist({ ...options, cacher: invalid, trackBatchRecovery: "confirm-added" }),
        /An unconfirmed track batch requires a playlist ID/,
    );
    assert.deepEqual(lookupCalls, []);
});
