import type { ResolvedTrack } from "../music-provider/abstract/index.ts";
import type { CachedPlaylist, Cacher, CacherSnapshot, PlaylistCreationProgress, TrackAppendProgress } from "./abstract/index.ts";
import { emptySnapshot, recordFoundTracks, recordPlaylist, recordPlaylistCreation } from "./snapshot.ts";

/** Keep import progress in memory. */
export class RamCacher implements Cacher {
    private readonly snapshot: CacherSnapshot;

    /** Start an empty cache or copy an existing snapshot. */
    constructor(snapshot?: CacherSnapshot) {
        this.snapshot = snapshot ? structuredClone(snapshot) : emptySnapshot();
    }

    /** Return a detached copy of the current progress. */
    getSnapshot(): CacherSnapshot {
        return structuredClone(this.snapshot);
    }

    /** Checkpoint the result of a completed search, including an empty result. */
    cacheFoundTracks(tracks: readonly ResolvedTrack[], lastSearchedIndex: number): void {
        recordFoundTracks(this.snapshot, tracks, lastSearchedIndex);
    }

    /** Save the destination ID and clear creation progress. */
    cachePlaylist(playlist: CachedPlaylist): void {
        recordPlaylist(this.snapshot, playlist);
    }

    /** Save or clear progress for an unconfirmed or retryable creation. */
    cachePlaylistCreation(progress: PlaylistCreationProgress | undefined): void {
        recordPlaylistCreation(this.snapshot, progress);
    }

    /** Save the confirmed track count and current batch status together. */
    cacheTrackAppend(progress: TrackAppendProgress): void {
        this.snapshot.trackAppend = { ...progress };
    }
}
