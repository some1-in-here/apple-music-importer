import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ResolvedTrack, Track } from "../music-provider/abstract/index.ts";
import type { CachedPlaylist, Cacher, CacherSnapshot, PlaylistCreationProgress, TrackAppendProgress } from "./abstract/index.ts";
import { emptySnapshot, recordFoundTracks, recordPlaylist, recordPlaylistCreation } from "./snapshot.ts";

const snapshotVersion = 4;
const legacyTrackFile = /^found-tracks-(-1|\d+)\.json$/;

/** Read and checkpoint import progress on disk. */
export class FsCacher implements Cacher {
    readonly folderPath: string;

    /** Open an existing cache directory or create a new one. */
    constructor(resumeDir?: string) {
        if (resumeDir !== undefined) {
            if (!resumeDir.trim()) throw new Error("Resume directory must be non-empty");
            this.folderPath = realpathSync(resumeDir);
        } else {
            const root = resolve("tmp");
            mkdirSync(root, { recursive: true });
            this.folderPath = mkdtempSync(join(root, "import-"));
        }
    }

    /** Persist a detached snapshot once. Future writes go directly to disk. */
    static fromCacherSnapshot(source: Cacher, resumeDir?: string): FsCacher {
        const snapshot = source.getSnapshot();
        const cacher = new FsCacher(resumeDir);
        cacher.save(snapshot);
        return cacher;
    }

    /** Read the latest snapshot from disk. */
    getSnapshot(): CacherSnapshot {
        const state = readOptional(join(this.folderPath, "state.json"));
        if (state !== undefined) return readSnapshot(JSON.parse(state));
        return readLegacyFiles(this.folderPath);
    }

    /** Checkpoint the result of a completed search, including an empty result. */
    cacheFoundTracks(tracks: readonly ResolvedTrack[], lastSearchedIndex: number): void {
        const snapshot = this.getSnapshot();
        recordFoundTracks(snapshot, tracks, lastSearchedIndex);
        writeSnapshot(this.folderPath, snapshot);
    }

    /** Save the destination ID and clear creation progress. */
    cachePlaylist(playlist: CachedPlaylist): void {
        const snapshot = this.getSnapshot();
        recordPlaylist(snapshot, playlist);
        writeSnapshot(this.folderPath, snapshot);
    }

    /** Save or clear progress for an unconfirmed or retryable creation. */
    cachePlaylistCreation(progress: PlaylistCreationProgress | undefined): void {
        const snapshot = this.getSnapshot();
        recordPlaylistCreation(snapshot, progress);
        writeSnapshot(this.folderPath, snapshot);
    }

    /** Save the confirmed track count and current batch status together. */
    cacheTrackAppend(progress: TrackAppendProgress): void {
        const snapshot = this.getSnapshot();
        snapshot.trackAppend = progress;
        writeSnapshot(this.folderPath, snapshot);
    }

    private save(snapshot: CacherSnapshot): void {
        writeSnapshot(this.folderPath, snapshot);
    }
}

function writeSnapshot(folder: string, snapshot: CacherSnapshot): void {
    const file = join(folder, "state.json");
    const temporary = `${file}.next`;
    writeFileSync(temporary, JSON.stringify({ version: snapshotVersion, ...snapshot }, null, 2) + "\n",
        { mode: 0o600, flush: true });
    renameSync(temporary, file);
}

function readSnapshot(value: unknown): CacherSnapshot {
    const state = object(value);
    if (state.version === 1 || state.version === 2) {
        const upload = state.version === 1 ? state : object(state.upload);
        return validateSnapshot({
            nextSearchIndex: readCount(state.nextTrack),
            trackIdsInOrder: readTrackIds(state.trackIds),
            tracksById: {},
            ...readLegacyProgress(optionalString(state.playlistId), optionalString(upload.playlistName),
                upload.added, upload.pending, "end"),
        });
    }
    if (state.version !== 3 && state.version !== snapshotVersion) throw new Error("Unsupported cache snapshot version");

    const tracks = {
        nextSearchIndex: readCount(state.nextSearchIndex),
        trackIdsInOrder: readTrackIds(state.trackIdsInOrder),
        tracksById: readTrackMetadata(state.tracksById),
    };
    if (state.version === 3) {
        const playlist = object(state.playlist);
        const upload = object(state.upload);
        return validateSnapshot({
            ...tracks,
            ...readLegacyProgress(optionalString(playlist.id), optionalString(playlist.name),
                upload.uploadedTrackCount, upload.pendingWrite, "endExclusive"),
        });
    }

    return validateSnapshot({
        ...tracks,
        playlist: readPlaylist(state.playlist),
        playlistCreation: readPlaylistCreation(state.playlistCreation),
        trackAppend: readTrackAppend(state.trackAppend),
    });
}

function readTrackMetadata(value: unknown): Record<string, Track> {
    return Object.fromEntries(Object.entries(object(value)).map(([id, value]) => {
        const track = object(value);
        if (typeof track.artist !== "string" || typeof track.title !== "string") {
            throw new Error(`Invalid cached track metadata for ${id}`);
        }
        return [id, { artist: track.artist, title: track.title }];
    }));
}

function readPlaylist(value: unknown): CachedPlaylist | undefined {
    if (value === undefined) return undefined;
    const { id, name } = object(value);
    const playlistId = optionalString(id);
    if (!playlistId) throw new Error("A cached playlist requires an ID");
    return { id: playlistId, name: optionalString(name) };
}

function readPlaylistCreation(value: unknown): PlaylistCreationProgress | undefined {
    if (value === undefined) return undefined;
    const { status, requestedName } = object(value);
    const name = optionalString(requestedName);
    if (status === "unconfirmed") return { status, requestedName: name };
    if (status === "ready" && name) return { status, requestedName: name };
    throw new Error("Invalid playlist creation progress");
}

function readTrackAppend(value: unknown): TrackAppendProgress {
    const { status, confirmedTrackCount: rawCount, endExclusive } = object(value);
    const confirmedTrackCount = readCount(rawCount);
    if (status === "ready") return { status, confirmedTrackCount };
    if (status === "unconfirmed") return { status, confirmedTrackCount, endExclusive: readCount(endExclusive) };
    throw new Error("Invalid track append progress");
}

/** Map the shared recovery marker in older caches to the stage that owns it. */
function readLegacyProgress(
    id: string | undefined, name: string | undefined, added: unknown, pending: unknown, batchEndKey: string,
): Pick<CacherSnapshot, "playlist" | "playlistCreation" | "trackAppend"> {
    const confirmedTrackCount = readCount(added);
    const operation = pending === null ? undefined : object(pending);
    const playlist = id ? { id, name } : undefined;
    let playlistCreation: PlaylistCreationProgress | undefined;
    let trackAppend: TrackAppendProgress = { status: "ready", confirmedTrackCount };

    if (operation?.kind === "create") {
        if (!playlist) playlistCreation = { status: "unconfirmed", requestedName: name };
    } else if (operation?.kind === "append") {
        trackAppend = { status: "unconfirmed", confirmedTrackCount, endExclusive: readCount(operation[batchEndKey]) };
    } else if (operation) {
        throw new Error("Invalid recovery marker in the legacy cache");
    }
    if (!playlist && !playlistCreation && name) playlistCreation = { status: "ready", requestedName: name };

    return { playlist, playlistCreation, trackAppend };
}

function readLegacyFiles(folder: string): CacherSnapshot {
    const batches = readdirSync(folder)
        .flatMap(file => {
            const index = legacyTrackFile.exec(file)?.[1];
            return index === undefined ? [] : [{ index: Number(index), file }];
        })
        .sort((first, second) => first.index - second.index);
    const trackIds = batches.flatMap(({ file }) => readTrackIds(JSON.parse(readFileSync(join(folder, file), "utf8"))));
    const playlistId = readOptional(join(folder, "playlist.txt"))?.trim() || undefined;
    const uploadText = readOptional(join(folder, "upload.json"));
    if (batches.length === 0 && !playlistId && uploadText === undefined) return emptySnapshot();

    const upload: Record<string, unknown> = uploadText === undefined
        ? { added: 0, pending: playlistId && trackIds.length ? { kind: "append", end: trackIds.length } : null }
        : object(JSON.parse(uploadText));
    return validateSnapshot({
        nextSearchIndex: (batches.at(-1)?.index ?? -1) + 1,
        trackIdsInOrder: trackIds,
        tracksById: {},
        ...readLegacyProgress(playlistId, optionalString(upload.playlistName), upload.added, upload.pending, "end"),
    });
}

function validateSnapshot(snapshot: CacherSnapshot): CacherSnapshot {
    const { trackAppend, playlist, playlistCreation, trackIdsInOrder } = snapshot;
    const { confirmedTrackCount } = trackAppend;
    if (confirmedTrackCount > trackIdsInOrder.length) throw new Error("Invalid confirmed track count in the cache");
    if (playlist && playlistCreation) throw new Error("A known playlist cannot have creation progress");
    if (!playlist && (confirmedTrackCount || trackAppend.status === "unconfirmed")) {
        throw new Error("Track append progress requires a playlist ID");
    }
    if (trackAppend.status === "unconfirmed" &&
        (trackAppend.endExclusive <= confirmedTrackCount || trackAppend.endExclusive > trackIdsInOrder.length)) {
        throw new Error("Invalid unconfirmed track batch in the cache");
    }
    return snapshot;
}

function readOptional(path: string): string | undefined {
    try {
        return readFileSync(path, "utf8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
    }
}

function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid cache snapshot object");
    return value as Record<string, unknown>;
}

function readTrackIds(value: unknown): string[] {
    if (!Array.isArray(value) || value.some(id => typeof id !== "string" || !id.trim())) {
        throw new Error("Expected an array of track IDs in the cache");
    }
    return value;
}

function readCount(value: unknown): number {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Invalid count in the cache");
    return value;
}

function optionalString(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value : undefined;
}
