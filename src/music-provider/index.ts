import type { Logger } from "../logger.ts";
import { createAppleProvider, parseAppleConfig } from "./apple/index.ts";
import type { AppleMusicConfig } from "./apple/index.ts";
import type { MusicProvider } from "./abstract/index.ts";

export { ProviderWriteRejectedError } from "./abstract/index.ts";
export type { MusicProvider, Playlist, ResolvedTrack, Track } from "./abstract/index.ts";
export type { AppleMusicConfig } from "./apple/index.ts";
export type MusicProviderConfig = AppleMusicConfig;

export function parseMusicProviderConfig(value: unknown): MusicProviderConfig {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("provider must be an object containing exactly one music provider");
    }

    const entries = Object.entries(value);
    if (entries.length !== 1) {
        throw new Error("Configure exactly one music provider in provider");
    }

    const [[kind, config]] = entries;
    switch (kind) {
        case "apple": return parseAppleConfig(config);
        default: throw new Error("Unsupported music provider: " + kind);
    }
}

export function createMusicProvider(config: MusicProviderConfig, logger?: Logger): MusicProvider {
    switch (config.kind) {
        case "apple": return createAppleProvider(config, logger);
    }
}
