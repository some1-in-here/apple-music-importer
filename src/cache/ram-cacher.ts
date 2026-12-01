import type { Cacher } from "./abstract/index.ts";
import { createImportState } from "../playlist-import/state/index.ts";
import type { ImportState } from "../playlist-import/state/index.ts";

export class RamCacher implements Cacher {
    private snapshot: ImportState;

    constructor(snapshot: ImportState = createImportState()) {
        this.snapshot = structuredClone(snapshot);
    }

    getSnapshot(): ImportState {
        return structuredClone(this.snapshot);
    }

    setSnapshot(snapshot: ImportState): void {
        this.snapshot = structuredClone(snapshot);
    }
}
