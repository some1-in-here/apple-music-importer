import type { ResolvedTrack } from "../music-provider/abstract/index.ts";
import type { CachedPlaylist, CacherSnapshot, PlaylistCreationProgress } from "./abstract/index.ts";

export function emptySnapshot(): CacherSnapshot {
    return {
        nextSearchIndex: 0,
        trackIdsInOrder: [],
        tracksById: {},
        trackAppend: { status: "ready", confirmedTrackCount: 0 },
    };
}

export function recordFoundTracks(snapshot: CacherSnapshot, tracks: readonly ResolvedTrack[], lastSearchedIndex: number): void {
    if (!Number.isSafeInteger(lastSearchedIndex) || lastSearchedIndex < snapshot.nextSearchIndex) {
        throw new Error("Expected the index of a new search result");
    }
    for (const { id, track } of tracks) {
        snapshot.trackIdsInOrder.push(id);
        // Treat every provider ID as a data key, including "__proto__".
        Object.defineProperty(snapshot.tracksById, id, {
            value: { ...track }, enumerable: true, configurable: true, writable: true,
        });
    }
    snapshot.nextSearchIndex = lastSearchedIndex + 1;
}

export function recordPlaylist(snapshot: CacherSnapshot, playlist: CachedPlaylist): void {
    if (!playlist.id.trim()) throw new Error("A cached playlist requires an ID");
    snapshot.playlist = { ...playlist };
    delete snapshot.playlistCreation;
}

export function recordPlaylistCreation(snapshot: CacherSnapshot, progress: PlaylistCreationProgress | undefined): void {
    if (snapshot.playlist) throw new Error("The destination playlist is already known");
    snapshot.playlistCreation = progress && { ...progress };
}
