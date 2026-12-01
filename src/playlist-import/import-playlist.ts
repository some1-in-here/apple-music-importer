import type { Logger } from "../logger.ts";
import { appendTracks } from "./append-tracks.ts";
import { recoverUnconfirmedOperation } from "./recovery.ts";
import { resolvePlaylist } from "./resolve-playlist.ts";
import { resolveTracks } from "./resolve-tracks.ts";
import { ImportSession } from "./session.ts";
import type { ImportOptions, ImportResult } from "./types.ts";

export async function importPlaylist(options: ImportOptions, logger?: Logger): Promise<ImportResult> {
    logger?.info("Starting playlist import");
    const { provider, cacher, tracks, playlist, recovery, lookupDelayMs } = options;
    const session = new ImportSession(cacher);

    recoverUnconfirmedOperation(session, recovery);
    const previouslyConfirmed = session.confirmedTrackCount;
    const search = await resolveTracks(provider, session, tracks, lookupDelayMs, logger);
    const trackIds = session.snapshot.search.trackIdsInOrder;

    if (session.hasRemainingTracks) {
        const destination = session.playlist;
        if (destination.kind !== "unselected" && destination.kind !== "selected") {
            throw new Error("Unconfirmed operation must be recovered before import");
        }
        const selected = await resolvePlaylist(provider, destination, playlist, logger);
        await appendTracks(provider, selected, trackIds, logger);
    }

    return {
        playlistId: session.playlistId ?? playlist?.id,
        search,
        append: {
            added: session.confirmedTrackCount - previouslyConfirmed,
            totalAdded: session.confirmedTrackCount,
            remaining: trackIds.length - session.confirmedTrackCount,
        },
    };
}
