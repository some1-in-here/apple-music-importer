import type { Track } from "../../music-provider/abstract/index.ts";

export interface SearchState {
    readonly nextSearchIndex: number;
    readonly trackIdsInOrder: readonly string[];
    readonly tracksById: Readonly<Record<string, Readonly<Track>>>;
}
