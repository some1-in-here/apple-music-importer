import type { ResolvedTrack, Track } from "../../music-provider/abstract/index.ts";

export interface CachedPlaylist {
    id: string;
    name?: string;
}

export type PlaylistCreationProgress =
    | { status: "ready"; requestedName: string }
    | { status: "unconfirmed"; requestedName?: string };

export type TrackAppendProgress =
    | { status: "ready"; confirmedTrackCount: number }
    | { status: "unconfirmed"; confirmedTrackCount: number; endExclusive: number };

export interface CacherSnapshot {
    /** Zero-based position where the next catalog search should start. */
    nextSearchIndex: number;
    /** Provider track IDs in import order, including repeated tracks. */
    trackIdsInOrder: string[];
    /** Track metadata by provider ID. It can be missing for manually added or legacy IDs. */
    tracksById: Record<string, Track>;
    playlist?: CachedPlaylist;
    playlistCreation?: PlaylistCreationProgress;
    trackAppend: TrackAppendProgress;
}

export interface Cacher {
    /** Return a detached snapshot of import progress. */
    getSnapshot(): CacherSnapshot;
    /** Append the results of a completed search, including an empty result. */
    cacheFoundTracks(tracks: readonly ResolvedTrack[], lastSearchedIndex: number): void;
    /** Save the known playlist and clear its creation state together. */
    cachePlaylist(playlist: CachedPlaylist): void;
    /** Save or clear the creation progress for a playlist whose ID is unknown. */
    cachePlaylistCreation(progress: PlaylistCreationProgress | undefined): void;
    /** Save the confirmed count and batch status together. */
    cacheTrackAppend(progress: TrackAppendProgress): void;
}
