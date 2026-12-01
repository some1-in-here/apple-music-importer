import type { Logger } from "../logger.ts";
import { ProviderWriteRejectedError } from "../music-provider/abstract/index.ts";
import type { MusicProvider } from "../music-provider/abstract/index.ts";
import { UnconfirmedTrackBatchError } from "./errors.ts";
import type { SelectedPlaylist } from "./playlist-state.ts";

const batchSize = 100;

export async function appendTracks(
    provider: MusicProvider, destination: SelectedPlaylist,
    trackIds: readonly string[], logger?: Logger,
): Promise<SelectedPlaylist> {
    let current = destination;
    while (current.confirmedTrackCount < trackIds.length) {
        const start = current.confirmedTrackCount;
        const ids = trackIds.slice(start, start + batchSize);
        const operation = current.beginAppend(start + ids.length);
        try {
            await provider.addTracksToPlaylist(operation.playlist.id, ids);
        } catch (error) {
            if (error instanceof ProviderWriteRejectedError) {
                operation.confirmNotApplied();
                throw error;
            }
            throw new UnconfirmedTrackBatchError(operation.playlist.id, operation, { cause: error });
        }
        current = operation.confirm();
        logger?.info("Added " + current.confirmedTrackCount + "/" + trackIds.length + " tracks to " + current.playlist.id);
    }
    return current;
}
