import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Cacher } from "./abstract/index.ts";
import { createImportState, parseImportState } from "../playlist-import/state/index.ts";
import type { ImportState } from "../playlist-import/state/index.ts";

const snapshotVersion = 5;

export class FsCacher implements Cacher {
    readonly folderPath: string;

    constructor(resumeDir?: string) {
        if (resumeDir !== undefined) {
            if (!resumeDir.trim()) throw new Error("Resume directory must be non-empty");
            this.folderPath = realpathSync(resumeDir);
        } else {
            const root = resolve("tmp");
            mkdirSync(root, { recursive: true });
            this.folderPath = mkdtempSync(join(root, "import-"));
        }
    }

    static fromCacherSnapshot(source: Cacher, resumeDir?: string): FsCacher {
        const cacher = new FsCacher(resumeDir);
        cacher.setSnapshot(source.getSnapshot());
        return cacher;
    }

    getSnapshot(): ImportState {
        let input: string;
        try {
            input = readFileSync(join(this.folderPath, "state.json"), "utf8");
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return createImportState();
            throw error;
        }
        const value: unknown = JSON.parse(input);
        if (!value || typeof value !== "object" || !("version" in value) || value.version !== snapshotVersion) {
            throw new Error("Unsupported cache snapshot version");
        }
        return parseImportState(value);
    }

    setSnapshot(snapshot: ImportState): void {
        const file = join(this.folderPath, "state.json");
        const temporary = file + ".next";
        writeFileSync(temporary, JSON.stringify({ version: snapshotVersion, ...snapshot }, null, 2) + "\n",
            { mode: 0o600, flush: true });
        renameSync(temporary, file);
    }
}
