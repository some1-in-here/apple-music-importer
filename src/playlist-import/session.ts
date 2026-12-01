import type { Cacher } from "../cache/abstract/index.ts";
import type { ResolvedTrack } from "../music-provider/abstract/index.ts";
import { createPlaylistHandle } from "./playlist-state.ts";
import type { PlaylistSessionState } from "./playlist-state.ts";
import { parseImportState } from "./state/index.ts";
import type { ImportState } from "./state/index.ts";

export class ImportSession {
    private state: ImportState;
    private readonly cacher: Cacher;
    private playlistRevision = 0;

    constructor(cacher: Cacher) {
        this.cacher = cacher;
        this.state = parseImportState(cacher.getSnapshot());
    }

    get snapshot(): ImportState {
        return structuredClone(this.state);
    }

    get playlist(): PlaylistSessionState {
        const revision = this.playlistRevision;
        return Object.freeze(createPlaylistHandle(this.state.playlist, next => {
            if (revision !== this.playlistRevision) throw new Error("Stale playlist state handle");
            this.commit({ ...this.state, playlist: next });
            this.playlistRevision++;
            return this.playlist;
        }));
    }

    get playlistId(): string | undefined {
        const state = this.state.playlist;
        return "playlist" in state ? state.playlist.id : undefined;
    }

    get confirmedTrackCount(): number {
        const state = this.state.playlist;
        return "confirmedTrackCount" in state ? state.confirmedTrackCount : 0;
    }

    get hasRemainingTracks(): boolean {
        return this.confirmedTrackCount < this.state.search.trackIdsInOrder.length;
    }

    recordSearchResult(index: number, match: ResolvedTrack | null): void {
        const search = this.state.search;
        if (!Number.isSafeInteger(index) || index !== search.nextSearchIndex) throw new Error("Expected the next search index");
        if (this.state.playlist.kind === "creation-unconfirmed" || this.state.playlist.kind === "append-unconfirmed") {
            throw new Error("Recover the unconfirmed operation before searching");
        }
        this.commit({
            ...this.state,
            search: {
                nextSearchIndex: index + 1,
                trackIdsInOrder: match ? [...search.trackIdsInOrder, match.id] : search.trackIdsInOrder,
                tracksById: match ? { ...search.tracksById, [match.id]: { ...match.track } } : search.tracksById,
            },
        });
    }

    private commit(next: ImportState): void {
        const validated = parseImportState(next);
        this.cacher.setSnapshot(validated);
        this.state = validated;
    }
}
