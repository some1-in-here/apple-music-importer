import { randomInt } from "node:crypto";
import type { CachedPlaylist, Cacher, CacherSnapshot, PlaylistCreationProgress } from "../cache/index.ts";
import type { Logger } from "../logger.ts";
import { ProviderWriteRejectedError } from "../music-provider/index.ts";
import type { MusicProviderApi, Playlist } from "../music-provider/index.ts";

export type PlaylistTarget = { id: string; name?: never } | { id?: never; name?: string };

export type PlaylistCreationRecovery =
    | { kind: "retry" }
    | { kind: "use-existing"; playlistId: string };

/** The provider may have created the playlist. Check the library before retrying. */
export class UnconfirmedPlaylistCreationError extends Error {
    constructor(requestedName?: string, options?: ErrorOptions) {
        const name = requestedName ? ` of "${requestedName}"` : "";
        super(`Creation${name} has an unknown outcome.`, options);
        this.name = "UnconfirmedPlaylistCreationError";
    }
}

/** Resolve the destination and track the outcome of a playlist creation request. */
export class PlaylistCreation {
    private readonly cacher: Cacher;
    private playlist?: CachedPlaylist;
    private progress?: PlaylistCreationProgress;

    constructor(cacher: Cacher, snapshot: CacherSnapshot) {
        this.cacher = cacher;
        this.playlist = snapshot.playlist;
        this.progress = snapshot.playlistCreation;
    }

    get playlistId(): string | undefined {
        return this.playlist?.id;
    }

    /** Apply an explicit decision before sending any more requests. */
    recover(decision?: PlaylistCreationRecovery): void {
        if (this.progress?.status !== "unconfirmed") {
            if (decision) throw new Error("There is no unconfirmed playlist creation to recover");
            return;
        }

        const { requestedName } = this.progress;
        switch (decision?.kind) {
            case "retry":
                this.markRetryable(requestedName);
                return;
            case "use-existing":
                this.confirm({ id: decision.playlistId.trim(), name: requestedName });
                return;
            default:
                throw new UnconfirmedPlaylistCreationError(requestedName);
        }
    }

    /** Reuse a known destination or create a playlist and confirm its returned ID. */
    async getOrCreate(provider: MusicProviderApi, target?: PlaylistTarget, logger?: Logger): Promise<string> {
        if (this.playlist) return this.playlist.id;
        if (this.progress?.status === "unconfirmed") {
            throw new UnconfirmedPlaylistCreationError(this.progress.requestedName);
        }
        if (target?.id) return this.confirm({ id: target.id });

        const requestedName = this.progress?.requestedName ?? target?.name ?? `Imported Playlist ${randomInt(65_536)}`;
        const creation = { status: "unconfirmed", requestedName } as const;
        this.cacher.cachePlaylistCreation(creation);
        this.progress = creation;

        let playlist: Playlist;
        try {
            playlist = await provider.createPlaylist(requestedName);
        } catch (error) {
            if (error instanceof ProviderWriteRejectedError) {
                this.markRetryable(requestedName);
                throw error;
            }
            throw new UnconfirmedPlaylistCreationError(requestedName, { cause: error });
        }

        if (typeof playlist?.id !== "string" || !playlist.id.trim()) {
            throw new UnconfirmedPlaylistCreationError(requestedName, {
                cause: new Error("Provider returned a playlist without an ID"),
            });
        }
        const id = this.confirm(playlist);
        logger?.info(`Created playlist ${id}`);
        return id;
    }

    /** Publish the destination and clear the creation state in one cache operation. */
    private confirm(playlist: CachedPlaylist): string {
        if (!playlist.id.trim()) throw new Error("A confirmed playlist requires an ID");
        this.cacher.cachePlaylist(playlist);
        this.playlist = playlist;
        this.progress = undefined;
        return playlist.id;
    }

    private markRetryable(requestedName?: string): void {
        const ready = requestedName ? { status: "ready", requestedName } as const : undefined;
        this.cacher.cachePlaylistCreation(ready);
        this.progress = ready;
    }
}
