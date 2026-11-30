import type { Cacher, TrackAppendProgress } from "../cache/index.ts";
import type { Logger } from "../logger.ts";
import { ProviderWriteRejectedError } from "../music-provider/index.ts";
import type { MusicProviderApi } from "../music-provider/index.ts";

export type TrackBatchRecovery = "retry" | "confirm-added";

type UnconfirmedBatch = Extract<TrackAppendProgress, { status: "unconfirmed" }>;

/** The provider may have accepted the last batch. Check it before retrying. */
export class UnconfirmedTrackBatchError extends Error {
    constructor(playlistId: string, batch: UnconfirmedBatch, options?: ErrorOptions) {
        const range = `${batch.confirmedTrackCount + 1}–${batch.endExclusive}`;
        super(`Adding tracks ${range} to ${playlistId} has an unknown outcome.`, options);
        this.name = "UnconfirmedTrackBatchError";
    }
}

const batchSize = 100;

/** Track confirmed additions and the boundary of the most recent unconfirmed batch. */
export class TrackAppend {
    private readonly cacher: Cacher;
    private progress: TrackAppendProgress;

    constructor(cacher: Cacher, progress: TrackAppendProgress) {
        this.cacher = cacher;
        this.progress = progress;
    }

    get confirmedTrackCount(): number {
        return this.progress.confirmedTrackCount;
    }

    /** Resolve an unconfirmed batch for a known destination playlist. */
    recover(playlistId: string, decision?: TrackBatchRecovery): void {
        if (this.progress.status !== "unconfirmed") {
            throw new Error("There is no unconfirmed track batch to recover");
        }
        switch (decision) {
            case "confirm-added":
                this.confirm(this.progress);
                return;
            case "retry":
                this.markReady(this.confirmedTrackCount);
                return;
            default:
                throw new UnconfirmedTrackBatchError(playlistId, this.progress);
        }
    }

    /** Send the remaining IDs in order, checkpointing each batch before and after the provider request. */
    async append(provider: MusicProviderApi, playlistId: string, trackIds: readonly string[], logger?: Logger): Promise<void> {
        if (this.progress.status === "unconfirmed") throw new UnconfirmedTrackBatchError(playlistId, this.progress);

        for (let start = this.confirmedTrackCount; start < trackIds.length; start += batchSize) {
            const ids = trackIds.slice(start, start + batchSize);
            const batch: UnconfirmedBatch = { status: "unconfirmed", confirmedTrackCount: start, endExclusive: start + ids.length };
            this.cacher.cacheTrackAppend(batch);
            this.progress = batch;

            try {
                await provider.addTracksToPlaylist(playlistId, ids);
            } catch (error) {
                if (error instanceof ProviderWriteRejectedError) {
                    this.markReady(start);
                    throw error;
                }
                throw new UnconfirmedTrackBatchError(playlistId, batch, { cause: error });
            }

            this.confirm(batch);
            logger?.info(`Added ${this.confirmedTrackCount}/${trackIds.length} tracks to ${playlistId}`);
        }
    }

    /** Advance the confirmed count and clear the batch in one cache operation. */
    private confirm(batch: UnconfirmedBatch): void {
        this.markReady(batch.endExclusive);
    }

    private markReady(confirmedTrackCount: number): void {
        const ready = { status: "ready", confirmedTrackCount } as const;
        this.cacher.cacheTrackAppend(ready);
        this.progress = ready;
    }
}
