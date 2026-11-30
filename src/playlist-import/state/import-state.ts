import type { SearchState } from "./search-state.ts";
import type { PlaylistState } from "./playlist-state.ts";

export interface ImportState {
    readonly search: SearchState;
    readonly playlist: PlaylistState;
}

export function createImportState(): ImportState {
    return {
        search: { nextSearchIndex: 0, trackIdsInOrder: [], tracksById: {} },
        playlist: { kind: "unselected" },
    };
}
