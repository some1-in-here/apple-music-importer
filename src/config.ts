import { readFileSync } from "node:fs";
import type { Logger } from "./logger.ts";
import { createMusicProvider } from "./music-provider/index.ts";
import type { MusicProviderApi } from "./music-provider/index.ts";
import type { PlaylistTarget } from "./import-playlist.ts";

export interface Config {
    songsPath: string;
    provider: MusicProviderApi;
    playlist: PlaylistTarget;
    resumeDir?: string;
}

function object(value: unknown, field: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${field} must be an object`);
    }
    return value as Record<string, unknown>;
}

function nonEmptyString(value: unknown, field: string): string {
    if (typeof value !== "string" || !value.trim()) {
        throw new Error(`${field} must be a non-empty string`);
    }
    return value.trim();
}

function optionalString(value: unknown, field: string): string | undefined {
    return value === undefined ? undefined : nonEmptyString(value, field);
}

export function readConfig(path: string, playlistNameOverride?: string, logger?: Logger): Config {
    const input = readFileSync(path, "utf8");
    let value: unknown;
    try {
        value = JSON.parse(input);
    } catch (cause) {
        throw new SyntaxError(`Invalid JSON in ${path}`, { cause });
    }

    const config = object(value, "Config");
    const playlist = config.playlist === undefined ? undefined : object(config.playlist, "playlist");
    let playlistId = optionalString(playlist?.id, "playlist.id");
    let playlistName = optionalString(playlist?.name, "playlist.name");

    if (playlistId && playlistName) throw new Error("Set either playlist.id or playlist.name");
    if (!playlist) {
        // Old configs gave the playlist ID precedence over the name.
        const credentials = config.credentials === undefined ? {} : object(config.credentials, "credentials");
        playlistId = optionalString(credentials.playlistId ?? config.playlistId, "playlistId");
        playlistName = optionalString(credentials.playlistName, "credentials.playlistName");
    }
    if (playlistNameOverride !== undefined) {
        if (playlist?.id !== undefined) throw new Error("--playlist-name cannot be used with playlist.id");
        playlistName = nonEmptyString(playlistNameOverride, "--playlist-name");
    }
    const target: PlaylistTarget = playlistId ? { id: playlistId } : { name: playlistName };

    const previousOutput = config.previousOutputInfo === undefined
        ? undefined
        : object(config.previousOutputInfo, "previousOutputInfo");

    return {
        songsPath: nonEmptyString(config.songsPath, "songsPath"),
        provider: createMusicProvider(config, logger),
        playlist: target,
        resumeDir: previousOutput && nonEmptyString(previousOutput.dir, "previousOutputInfo.dir"),
    };
}
