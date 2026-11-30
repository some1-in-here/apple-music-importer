import type { Logger } from "../logger.ts";
import { createAppleProvider } from "./apple/index.ts";
import type { MusicProviderApi } from "./abstract/index.ts";

export { ProviderWriteRejectedError } from "./abstract/index.ts";
export type { MusicProviderApi, Playlist, ResolvedTrack, Track } from "./abstract/index.ts";

/** Create a provider client from the credentials and options in an import config. */
export function createMusicProvider(config: Readonly<Record<string, unknown>>, logger?: Logger): MusicProviderApi {
    return createAppleProvider(config.credentials, config.appleApi, logger);
}
