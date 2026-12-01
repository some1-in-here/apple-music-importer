import { setTimeout } from "node:timers/promises";
import type { Logger } from "../logger.ts";
import type { MusicProvider, Track } from "../music-provider/abstract/index.ts";
import type { ImportSession } from "./session.ts";
import type { ImportResult } from "./types.ts";

export async function resolveTracks(
    provider: MusicProvider, session: ImportSession, tracks: readonly Track[],
    lookupDelayMs = 0, logger?: Logger,
): Promise<ImportResult["search"]> {
    const result = { processed: 0, found: 0, notFound: 0 };
    for (let index = session.snapshot.search.nextSearchIndex; index < tracks.length; index++) {
        if (lookupDelayMs) await setTimeout(lookupDelayMs);
        logger?.debug("Looking up track " + (index + 1) + "/" + tracks.length);
        const match = await provider.findTrack(tracks[index]);
        session.recordSearchResult(index, match);
        result.processed++;
        if (match) result.found++;
        else result.notFound++;
    }
    return result;
}
