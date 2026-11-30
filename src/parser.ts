import type { Logger } from "./logger.ts";
import type { Track } from "./music-provider/index.ts";

/** Parse an Artist - Title list, skipping blank and invalid lines. */
export function parseTracks(text: string, logger?: Logger): Track[] {
    const tracks: Track[] = [];

    for (const [index, raw] of text.split("\n").entries()) {
        const line = raw.trim();
        if (!line) continue;

        const separator = line.indexOf(" - ");
        const artist = line.slice(0, separator).trim();
        const title = line.slice(separator + 3).trim();
        if (separator === -1 || !artist || !title) {
            logger?.warn(`Skipping line ${index + 1}: expected "Artist - Title"`);
            continue;
        }
        tracks.push({ artist, title });
    }
    logger?.debug(`Parsed ${tracks.length} tracks`);
    return tracks;
}
