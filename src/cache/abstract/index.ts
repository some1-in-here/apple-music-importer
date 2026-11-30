import type { ImportState } from "../../playlist-import/state/index.ts";

/** Snapshots are detached on both read and write. */
export interface Cacher {
    getSnapshot(): ImportState;
    setSnapshot(snapshot: ImportState): void;
}
