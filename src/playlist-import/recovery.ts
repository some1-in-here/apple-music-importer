import { UnconfirmedPlaylistCreationError, UnconfirmedTrackBatchError } from "./errors.ts";
import type { ImportSession } from "./session.ts";

export type Recovery =
    | { kind: "create-playlist"; action: "retry" }
    | { kind: "create-playlist"; action: "use-existing"; playlistId: string }
    | { kind: "append-tracks"; action: "retry" | "confirm-added" };

export function recoverUnconfirmedOperation(session: ImportSession, recovery?: Recovery): void {
    const state = session.playlist;
    switch (state.kind) {
        case "creation-unconfirmed":
            if (!recovery) throw new UnconfirmedPlaylistCreationError(state.requestedName);
            if (recovery.kind !== "create-playlist") throw new Error("Recovery does not match the unconfirmed operation");
            if (recovery.action === "retry") state.confirmNotApplied();
            else state.confirm({ id: recovery.playlistId.trim(), name: state.requestedName });
            return;
        case "append-unconfirmed":
            if (!recovery) throw new UnconfirmedTrackBatchError(state.playlist.id, state);
            if (recovery.kind !== "append-tracks") throw new Error("Recovery does not match the unconfirmed operation");
            if (recovery.action === "retry") state.confirmNotApplied();
            else state.confirm();
            return;
        default:
            if (recovery) throw new Error("There is no unconfirmed operation to recover");
    }
}
