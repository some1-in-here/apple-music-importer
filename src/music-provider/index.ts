import type { Logger } from "../logger.ts";
import { createAppleProvider, parseAppleConfig } from "./apple/index.ts";
import type { AppleMusicConfig } from "./apple/index.ts";
import type { MusicProvider } from "./abstract/index.ts";

export { ProviderWriteRejectedError } from "./abstract/index.ts";
export type { MusicProvider, Playlist, ResolvedTrack, Track } from "./abstract/index.ts";
export type { AppleMusicConfig } from "./apple/index.ts";
export type MusicProviderConfig = AppleMusicConfig;

export function parseMusicProviderConfig(config: Readonly<Record<string, unknown>>): MusicProviderConfig {
    return parseAppleConfig(config.credentials, config.appleApi);
}

export function createMusicProvider(config: MusicProviderConfig, logger?: Logger): MusicProvider {
    switch (config.kind) {
        case "apple": return createAppleProvider(config, logger);
    }
}
