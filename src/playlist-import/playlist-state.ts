import type { PlaylistReference, PlaylistState } from "./state/index.ts";

export interface UnconfirmedOperation<Confirmation, ConfirmedState, RejectedState> {
    confirm(result: Confirmation): ConfirmedState;
    confirmNotApplied(): RejectedState;
}

export interface UnselectedPlaylist {
    readonly kind: "unselected";
    readonly requestedName?: string;
    select(playlist: PlaylistReference): SelectedPlaylist;
    beginCreation(name: string): UnconfirmedPlaylistCreation;
}

export interface UnconfirmedPlaylistCreation extends UnconfirmedOperation<PlaylistReference, SelectedPlaylist, UnselectedPlaylist> {
    readonly kind: "creation-unconfirmed";
    readonly requestedName: string;
}

export interface SelectedPlaylist {
    readonly kind: "selected";
    readonly playlist: PlaylistReference;
    readonly confirmedTrackCount: number;
    beginAppend(endExclusive: number): UnconfirmedTrackAppend;
}

export interface UnconfirmedTrackAppend extends UnconfirmedOperation<void, SelectedPlaylist, SelectedPlaylist> {
    readonly kind: "append-unconfirmed";
    readonly playlist: PlaylistReference;
    readonly confirmedTrackCount: number;
    readonly endExclusive: number;
}

export type PlaylistSessionState = UnselectedPlaylist | UnconfirmedPlaylistCreation | SelectedPlaylist | UnconfirmedTrackAppend;

type Transition = (next: PlaylistState) => PlaylistSessionState;

function expectKind<K extends PlaylistSessionState["kind"]>(
    state: PlaylistSessionState, kind: K,
): Extract<PlaylistSessionState, { kind: K }> {
    if (state.kind !== kind) throw new Error("Unexpected playlist state after transition");
    return state as Extract<PlaylistSessionState, { kind: K }>;
}

/** Handles contain detached data and can only commit through the owning session. */
export function createPlaylistHandle(state: PlaylistState, transition: Transition): PlaylistSessionState {
    const select = (playlist: PlaylistReference) => expectKind(transition({
        kind: "selected", playlist: { ...playlist }, confirmedTrackCount: 0,
    }), "selected");

    switch (state.kind) {
        case "unselected":
            return {
                ...state,
                select,
                beginCreation: requestedName => expectKind(transition({
                    kind: "creation-unconfirmed", requestedName,
                }), "creation-unconfirmed"),
            };
        case "creation-unconfirmed":
            return {
                ...state,
                confirm: select,
                confirmNotApplied: () => expectKind(transition({
                    kind: "unselected", requestedName: state.requestedName,
                }), "unselected"),
            };
        case "selected":
            return {
                ...state, playlist: Object.freeze({ ...state.playlist }),
                beginAppend: endExclusive => expectKind(transition({
                    kind: "append-unconfirmed", playlist: state.playlist,
                    confirmedTrackCount: state.confirmedTrackCount, endExclusive,
                }), "append-unconfirmed"),
            };
        case "append-unconfirmed": {
            const finish = (confirmedTrackCount: number) => expectKind(transition({
                kind: "selected", playlist: state.playlist, confirmedTrackCount,
            }), "selected");
            return {
                ...state, playlist: Object.freeze({ ...state.playlist }),
                confirm: () => finish(state.endExclusive),
                confirmNotApplied: () => finish(state.confirmedTrackCount),
            };
        }
    }
}
