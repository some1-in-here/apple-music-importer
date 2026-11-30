import { readFileSync } from "node:fs";
import { RamCacher } from "./cache/index.ts";
import type { Cacher } from "./cache/index.ts";
import { readConfig } from "./config.ts";
import type { Config } from "./config.ts";
import { importPlaylist } from "./import-playlist.ts";
import type { PlaylistCreationRecovery, TrackBatchRecovery } from "./import-playlist.ts";
import type { Logger } from "./logger.ts";
import { parseTracks } from "./parser.ts";

interface ConfigImportExecution {
    cacher?: Cacher;
    playlistCreationRecovery?: PlaylistCreationRecovery;
    trackBatchRecovery?: TrackBatchRecovery;
    lookupDelayMs?: number;
}

export interface ConfigImportOptions extends ConfigImportExecution {
    configPath: string;
    playlistName?: string;
}

/** Import using a JSON config file. A fresh RAM cache is used unless one is supplied. */
export async function importFromConfig(options: ConfigImportOptions, logger?: Logger) {
    const config = readConfig(options.configPath, options.playlistName, logger);
    return importConfiguredPlaylist(config, options, logger);
}

export async function importConfiguredPlaylist(config: Config, options: ConfigImportExecution, logger?: Logger) {
    const tracks = parseTracks(readFileSync(config.songsPath, "utf8"), logger);
    return importPlaylist({
        tracks,
        playlist: config.playlist,
        provider: config.provider,
        cacher: options.cacher ?? new RamCacher(),
        playlistCreationRecovery: options.playlistCreationRecovery,
        trackBatchRecovery: options.trackBatchRecovery,
        lookupDelayMs: options.lookupDelayMs ?? 1_000,
    }, logger);
}
