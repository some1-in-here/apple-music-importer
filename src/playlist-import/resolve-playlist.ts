import { randomInt } from "node:crypto";
import type { Logger } from "../logger.ts";
import { ProviderWriteRejectedError } from "../music-provider/abstract/index.ts";
import type { MusicProvider, Playlist } from "../music-provider/abstract/index.ts";
import { UnconfirmedPlaylistCreationError } from "./errors.ts";
import type { SelectedPlaylist, UnselectedPlaylist } from "./playlist-state.ts";
import type { PlaylistTarget } from "./types.ts";

export async function resolvePlaylist(
    provider: MusicProvider, destination: UnselectedPlaylist | SelectedPlaylist,
    target?: PlaylistTarget, logger?: Logger,
): Promise<SelectedPlaylist> {
    if (destination.kind === "selected") return destination;
    if (target?.id !== undefined) return destination.select({ id: target.id });
    const name = destination.requestedName ?? target?.name ?? "Imported Playlist " + randomInt(65_536);
    const operation = destination.beginCreation(name);
    let playlist: Playlist;
    try {
        playlist = await provider.createPlaylist(name);
    } catch (error) {
        if (error instanceof ProviderWriteRejectedError) {
            operation.confirmNotApplied();
            throw error;
        }
        throw new UnconfirmedPlaylistCreationError(name, { cause: error });
    }
    if (typeof playlist?.id !== "string" || !playlist.id.trim() || typeof playlist.name !== "string" || !playlist.name.trim()) {
        throw new UnconfirmedPlaylistCreationError(name, { cause: new Error("Provider returned an invalid playlist") });
    }
    const selected = operation.confirm(playlist);
    logger?.info("Created playlist " + selected.playlist.id);
    return selected;
}
