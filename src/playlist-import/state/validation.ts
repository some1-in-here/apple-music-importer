import type { ImportState } from "./import-state.ts";
import type { PlaylistReference, PlaylistState } from "./playlist-state.ts";
import type { Track } from "../../music-provider/abstract/index.ts";

function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid import state object");
    return value as Record<string, unknown>;
}

function count(value: unknown): number {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Invalid import state count");
    return value;
}

function nonEmpty(value: unknown): string {
    if (typeof value !== "string" || !value.trim()) throw new Error("Expected a non-empty string in import state");
    return value;
}

function optionalString(value: unknown): string | undefined {
    return value === undefined ? undefined : nonEmpty(value);
}

function reference(value: unknown): PlaylistReference {
    const { id, name } = object(value);
    return { id: nonEmpty(id), ...(name === undefined ? {} : { name: nonEmpty(name) }) };
}

function readPlaylist(value: unknown, trackCount: number): PlaylistState {
    const state = object(value);
    switch (state.kind) {
        case "unselected": {
            const requestedName = optionalString(state.requestedName);
            return requestedName === undefined ? { kind: "unselected" } : { kind: "unselected", requestedName };
        }
        case "creation-unconfirmed":
            return { kind: state.kind, requestedName: nonEmpty(state.requestedName) };
        case "selected":
        case "append-unconfirmed": {
            const playlist = reference(state.playlist);
            const confirmedTrackCount = count(state.confirmedTrackCount);
            if (confirmedTrackCount > trackCount) throw new Error("Confirmed count exceeds track IDs");
            if (state.kind === "selected") return { kind: state.kind, playlist, confirmedTrackCount };
            const endExclusive = count(state.endExclusive);
            if (endExclusive <= confirmedTrackCount || endExclusive > trackCount) throw new Error("Invalid unconfirmed batch range");
            return { kind: state.kind, playlist, confirmedTrackCount, endExclusive };
        }
        default: throw new Error("Invalid playlist state kind");
    }
}

export function parseImportState(value: unknown): ImportState {
    const state = object(value);
    const search = object(state.search);
    if (!Array.isArray(search.trackIdsInOrder)) throw new Error("Expected an array of track IDs");
    const trackIdsInOrder = search.trackIdsInOrder.map(nonEmpty);
    const tracksById = Object.fromEntries(Object.entries(object(search.tracksById)).map(([id, value]) => {
        const { artist, title } = object(value);
        if (typeof artist !== "string" || typeof title !== "string") throw new Error("Invalid track metadata");
        return [id, { artist, title } satisfies Track];
    }));
    return {
        search: { nextSearchIndex: count(search.nextSearchIndex), trackIdsInOrder, tracksById },
        playlist: readPlaylist(state.playlist, trackIdsInOrder.length),
    };
}
