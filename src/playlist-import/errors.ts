import type { UnconfirmedTrackAppend } from "./playlist-state.ts";

export class UnconfirmedPlaylistCreationError extends Error {
    constructor(requestedName: string, options?: ErrorOptions) {
        super('Creation of "' + requestedName + '" has an unknown outcome.', options);
        this.name = "UnconfirmedPlaylistCreationError";
    }
}

export class UnconfirmedTrackBatchError extends Error {
    constructor(playlistId: string, batch: Pick<UnconfirmedTrackAppend, "confirmedTrackCount" | "endExclusive">, options?: ErrorOptions) {
        super("Adding tracks " + (batch.confirmedTrackCount + 1) + "–" + batch.endExclusive + " to " + playlistId + " has an unknown outcome.", options);
        this.name = "UnconfirmedTrackBatchError";
    }
}
