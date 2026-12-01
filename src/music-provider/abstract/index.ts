export interface Track {
    title: string;
    artist: string;
}

export interface ResolvedTrack {
    id: string;
    track: Track;
}

export interface Playlist {
    id: string;
    name: string;
}

export interface MusicProvider {
    /** Resolve a search to a provider track, or return null if no result is found. */
    findTrack(track: Track): Promise<ResolvedTrack | null>;
    /** Create a playlist and return its provider ID and name. */
    createPlaylist(name: string): Promise<Playlist>;
    /** On success all IDs were accepted. ProviderWriteRejectedError means none were applied; other errors may include partial application. */
    addTracksToPlaylist(playlistId: string, trackIds: readonly string[]): Promise<void>;
}

/** The provider definitively rejected the write without changing the playlist. */
export class ProviderWriteRejectedError extends Error {}
