import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FsCacher, RamCacher } from "../src/cache/index.ts";
import { importPlaylist, createImportState, parseImportState } from "../src/playlist-import/index.ts";
import { ImportSession } from "../src/playlist-import/session.ts";
import { ProviderWriteRejectedError } from "../src/music-provider/index.ts";
import type { MusicProvider, Track } from "../src/music-provider/index.ts";

const track: Track = { title: "Song", artist: "Artist" };
const provider: MusicProvider = {
    async findTrack(track) { return { id: track.title, track }; },
    async createPlaylist(name) { return { id: "playlist", name }; },
    async addTracksToPlaylist() {},
};

test("typestate transitions preserve invariants and invalidate old handles", () => {
    const cacher = new RamCacher();
    const session = new ImportSession(cacher);
    const initial = session.playlist;
    if (initial.kind !== "unselected") assert.fail("Expected an unselected playlist");
    session.recordSearchResult(0, { id: "song", track });
    const creation = initial.beginCreation("Imported");
    assert.equal(cacher.getSnapshot().playlist.kind, "creation-unconfirmed");
    const retry = creation.confirmNotApplied();
    assert.equal(retry.requestedName, "Imported");
    assert.throws(() => creation.confirm({ id: "duplicate" }), /Stale/);
    const selected = retry.select({ id: "playlist" });
    assert.throws(() => selected.beginAppend(2), /range/);
    const append = selected.beginAppend(1);
    assert.equal(append.confirmNotApplied().confirmedTrackCount, 0);
    const next = session.playlist;
    if (next.kind !== "selected") assert.fail("Expected a selected playlist");
    assert.equal(next.beginAppend(1).confirm().confirmedTrackCount, 1);
    assert.throws(() => selected.beginAppend(1), /Stale/);
    // Compile-time check without executing the invalid transition.
    if (false) {
        // @ts-expect-error unselected state has no confirm method
        initial.confirm({ id: "invalid" });
    }
});

test("snapshot validation and storage reject malformed ranges and old versions", t => {
    const dir = mkdtempSync(join(tmpdir(), "import-state-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const initial = createImportState();
    assert.throws(() => parseImportState({
        ...initial,
        playlist: { kind: "append-unconfirmed", playlist: { id: "p" }, confirmedTrackCount: 0, endExclusive: 1 },
    }), /range/);
    const cacher = new RamCacher(initial);
    const session = new ImportSession(cacher);
    session.recordSearchResult(0, { id: "__proto__", track });
    const disk = FsCacher.fromCacherSnapshot(cacher, dir);
    assert.deepEqual(disk.getSnapshot(), cacher.getSnapshot());
    const snapshot = cacher.getSnapshot();
    assert.notEqual(snapshot.search.trackIdsInOrder, cacher.getSnapshot().search.trackIdsInOrder);
    writeFileSync(join(dir, "state.json"), JSON.stringify({ version: 4 }));
    assert.throws(() => disk.getSnapshot(), /Unsupported/);
});

test("unknown creation is recovered by ID; unknown append requires confirmation", async () => {
    const cacher = new RamCacher();
    const options = { tracks: [track], cacher, playlist: { name: "Imported" } };
    let creates = 0;
    let appends = 0;
    const interrupted: MusicProvider = {
        ...provider,
        async createPlaylist() { creates++; throw new Error("Disconnected"); },
        async addTracksToPlaylist() { appends++; throw new Error("Disconnected"); },
    };
    await assert.rejects(importPlaylist({ ...options, provider: interrupted }), /Creation.*unknown outcome/);
    await assert.rejects(importPlaylist({ ...options, provider: interrupted }), /unknown outcome/);
    await assert.rejects(importPlaylist({
        ...options, provider: interrupted,
        recovery: { kind: "create-playlist", action: "use-existing", playlistId: "recovered" },
    }), /Adding tracks.*unknown outcome/);
    await assert.rejects(importPlaylist({ ...options, provider: interrupted }), /unknown outcome/);
    const result = await importPlaylist({
        ...options, provider: interrupted, recovery: { kind: "append-tracks", action: "confirm-added" },
    });
    assert.equal(creates, 1);
    assert.equal(appends, 1);
    assert.deepEqual(result, {
        playlistId: "recovered", search: { processed: 0, found: 0, notFound: 0 },
        append: { added: 0, totalAdded: 1, remaining: 0 },
    });
});

test("definitively rejected batch retries without repeating confirmed work", async () => {
    const cacher = new RamCacher();
    const tracks = Array.from({ length: 101 }, (_, index) => ({ ...track, title: String(index) }));
    const batches: string[][] = [];
    let searches = 0;
    const client: MusicProvider = {
        ...provider,
        async findTrack(track) { searches++; return { id: track.title, track }; },
        async addTracksToPlaylist(_id, ids) {
            batches.push([...ids]);
            if (batches.length === 2) throw new ProviderWriteRejectedError("Rejected");
        },
    };
    const options = { tracks, provider: client, cacher };
    await assert.rejects(importPlaylist(options), /Rejected/);
    const result = await importPlaylist(options);
    assert.equal(searches, 101);
    assert.deepEqual(batches.map(batch => batch.length), [100, 1, 1]);
    assert.deepEqual(result.append, { added: 1, totalAdded: 101, remaining: 0 });
});

test("search resumes after failure; manually added IDs and misses remain independent", async () => {
    const cacher = new RamCacher();
    const tracks = [track, { ...track, title: "Missing" }];
    await assert.rejects(importPlaylist({
        tracks, cacher, provider: { ...provider, async findTrack(track) {
            if (track.title === "Missing") throw new Error("Disconnected");
            return { id: "song", track };
        } },
    }), /Disconnected/);
    const snapshot = cacher.getSnapshot();
    cacher.setSnapshot({ ...snapshot, search: { ...snapshot.search, trackIdsInOrder: [...snapshot.search.trackIdsInOrder, "manual"] } });
    const appended: string[] = [];
    const result = await importPlaylist({
        tracks, cacher, provider: { ...provider, async findTrack() { return null; },
            async addTracksToPlaylist(_id, ids) { appended.push(...ids); } },
    });
    assert.deepEqual(appended, ["song", "manual"]);
    assert.deepEqual(result.search, { processed: 1, found: 0, notFound: 1 });
    assert.equal(result.append.totalAdded, 2);
});

test("failed checkpoint leaves current handle usable", () => {
    const ram = new RamCacher();
    let fail = true;
    const session = new ImportSession({
        getSnapshot: () => ram.getSnapshot(),
        setSnapshot: state => { if (fail) throw new Error("Write failed"); ram.setSnapshot(state); },
    });
    const initial = session.playlist;
    if (initial.kind !== "unselected") assert.fail("Expected an unselected playlist");
    assert.throws(() => initial.beginCreation("Playlist"), /Write failed/);
    assert.equal(session.playlist.kind, "unselected");
    fail = false;
    assert.equal(initial.beginCreation("Playlist").kind, "creation-unconfirmed");
});
