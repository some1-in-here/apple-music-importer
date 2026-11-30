import { readFileSync } from "node:fs";
import { RamCacher } from "./cache/index.ts";
import type { Cacher } from "./cache/index.ts";
import { readConfig } from "./config.ts";
import type { Config } from "./config.ts";
import { importPlaylist } from "./playlist-import/index.ts";
import { createMusicProvider } from "./music-provider/index.ts";
import type { Recovery, ImportResult } from "./playlist-import/index.ts";
import type { Logger } from "./logger.ts";
import { parseTracks } from "./parser.ts";

interface ConfigImportExecution {
    cacher?: Cacher;
    recovery?: Recovery;
    lookupDelayMs?: number;
}

export interface ConfigImportOptions extends ConfigImportExecution {
    configPath: string;
    playlistName?: string;
}

/** Import using a JSON config file. A fresh RAM cache is used unless one is supplied. */
export async function importFromConfig(options: ConfigImportOptions, logger?: Logger): Promise<ImportResult> {
    const config = readConfig(options.configPath, options.playlistName);
    return importConfiguredPlaylist(config, options, logger);
}

export async function importConfiguredPlaylist(config: Config, options: ConfigImportExecution, logger?: Logger): Promise<ImportResult> {
    const tracks = parseTracks(readFileSync(config.songsPath, "utf8"), logger);
    return importPlaylist({
        tracks,
        playlist: config.playlist,
        provider: createMusicProvider(config.provider, logger),
        cacher: options.cacher ?? new RamCacher(),
        recovery: options.recovery,
        lookupDelayMs: options.lookupDelayMs ?? 1_000,
    }, logger);
}
