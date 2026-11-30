import { setTimeout } from "node:timers/promises";
import type { Cacher, CacherSnapshot } from "./cache/index.ts";
import type { Logger } from "./logger.ts";
import type { MusicProviderApi, Track } from "./music-provider/index.ts";
import { PlaylistCreation } from "./playlist-import/playlist-creation.ts";
import type { PlaylistCreationRecovery, PlaylistTarget } from "./playlist-import/playlist-creation.ts";
import { TrackAppend } from "./playlist-import/track-append.ts";
import type { TrackBatchRecovery } from "./playlist-import/track-append.ts";

export { UnconfirmedPlaylistCreationError } from "./playlist-import/playlist-creation.ts";
export { UnconfirmedTrackBatchError } from "./playlist-import/track-append.ts";
export type { PlaylistCreationRecovery, PlaylistTarget } from "./playlist-import/playlist-creation.ts";
export type { TrackBatchRecovery } from "./playlist-import/track-append.ts";

export interface ImportOptions {
    tracks: readonly Track[];
    provider: MusicProviderApi;
    cacher: Cacher;
    playlist?: PlaylistTarget;
    playlistCreationRecovery?: PlaylistCreationRecovery;
    trackBatchRecovery?: TrackBatchRecovery;
    lookupDelayMs?: number;
}

/** Resolve any interrupted write, finish catalog searches, then add the remaining tracks to the playlist. */
export async function importPlaylist(options: ImportOptions, logger?: Logger) {
    logger?.info("Starting playlist import");

    const { cacher, provider, playlist } = options;
    const snapshot = cacher.getSnapshot();
    const destination = new PlaylistCreation(cacher, snapshot);
    const appending = new TrackAppend(cacher, snapshot.trackAppend);
    if (options.playlistCreationRecovery && options.trackBatchRecovery) {
        throw new Error("Recover either playlist creation or a track batch");
    }
    destination.recover(options.playlistCreationRecovery);
    if (snapshot.trackAppend.status === "unconfirmed") {
        const playlistId = destination.playlistId;
        if (!playlistId) throw new Error("An unconfirmed track batch requires a playlist ID");
        appending.recover(playlistId, options.trackBatchRecovery);
    } else if (options.trackBatchRecovery) {
        throw new Error("There is no unconfirmed track batch to recover");
    }

    const trackIds = await resolveTrackIds(options, snapshot, logger);
    let playlistId = destination.playlistId ?? playlist?.id;

    if (trackIds.length > appending.confirmedTrackCount) {
        playlistId = await destination.getOrCreate(provider, playlist, logger);
        await appending.append(provider, playlistId, trackIds, logger);
    }

    return {
        playlistId,
        added: appending.confirmedTrackCount,
        notFound: Math.max(0, options.tracks.length - trackIds.length),
    };
}

/** Resume catalog searches at the cached cursor and save each completed search, including misses. */
async function resolveTrackIds(options: ImportOptions, snapshot: CacherSnapshot, logger?: Logger): Promise<string[]> {
    const { tracks, provider, cacher, lookupDelayMs } = options;
    const trackIds = [...snapshot.trackIdsInOrder];
    for (let index = snapshot.nextSearchIndex; index < tracks.length; index++) {
        if (lookupDelayMs) await setTimeout(lookupDelayMs);
        logger?.debug(`Looking up track ${index + 1}/${tracks.length}`);
        const match = await provider.findTrack(tracks[index]);
        cacher.cacheFoundTracks(match ? [match] : [], index);
        if (match) trackIds.push(match.id);
    }
    return trackIds;
}
