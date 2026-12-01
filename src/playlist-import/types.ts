import type { Cacher } from "../cache/abstract/index.ts";
import type { MusicProvider, Track } from "../music-provider/abstract/index.ts";
import type { Recovery } from "./recovery.ts";

export type PlaylistTarget = { id: string; name?: never } | { id?: never; name?: string };

export interface ImportOptions {
    tracks: readonly Track[];
    provider: MusicProvider;
    cacher: Cacher;
    playlist?: PlaylistTarget;
    recovery?: Recovery;
    lookupDelayMs?: number;
}

export interface ImportResult {
    playlistId?: string;
    search: { processed: number; found: number; notFound: number };
    append: { added: number; totalAdded: number; remaining: number };
}
