import type { Logger } from "../../logger.ts";
import { ProviderWriteRejectedError } from "../abstract/index.ts";
import type { MusicProvider, Playlist, ResolvedTrack, Track } from "../abstract/index.ts";
import { newStrategy } from "./strategies/new.ts";
import { oldStrategy } from "./strategies/old.ts";
import type { Credentials, Strategy } from "./strategy.ts";

export interface AppleApiOptions {
    strategy: "old" | "new";
    storefront: string;
}

const strategies = { old: oldStrategy, new: newStrategy };
const rejectedStatuses = new Set([400, 401, 403, 404, 405, 413, 415, 422, 429]);

class AppleMusicProvider implements MusicProvider {
    private readonly logger?: Logger;
    private readonly credentials: Credentials;
    private readonly strategy: Strategy;
    private readonly storefront: string;

    constructor(credentials: Credentials, options: AppleApiOptions, logger?: Logger) {
        this.logger = logger;
        this.credentials = credentials;
        this.strategy = strategies[options.strategy];
        this.storefront = options.storefront;
    }

    async findTrack(track: Track): Promise<ResolvedTrack | null> {
        const query = encodeURIComponent(`${track.artist} ${track.title}`);
        const response = await this.request(
            "catalog",
            `/catalog/${this.storefront}/search?term=${query}&types=songs&limit=1`,
        );
        type Song = { id?: unknown; attributes?: { artistName?: unknown; name?: unknown } };
        const result = await response.json() as { results?: { songs?: { data?: Song[] } } };
        if (!result?.results || typeof result.results !== "object" || Array.isArray(result.results)) {
            throw new Error("Apple Music returned an invalid search response");
        }
        const songs = result.results.songs;
        if (!songs) return null;
        if (!Array.isArray(songs.data)) throw new Error("Apple Music returned an invalid song list");
        if (songs.data.length === 0) return null;

        const song = songs.data[0];
        const id = song?.id;
        if (typeof id !== "string" || !id) throw new Error("Apple Music returned a track without an ID");
        this.logger?.debug(`Apple Music resolved track ${id}`);
        const { artistName, name } = song.attributes ?? {};
        return {
            id,
            track: {
                artist: typeof artistName === "string" ? artistName : track.artist,
                title: typeof name === "string" ? name : track.title,
            },
        };
    }

    async createPlaylist(name: string): Promise<Playlist> {
        const response = await this.request("library", "/me/library/playlists", {
            attributes: { name, description: "Created by importer" },
        });
        const result = await response.json() as { data?: { id?: unknown; attributes?: { name?: string } }[] };
        const playlist = result?.data?.[0];
        if (typeof playlist?.id !== "string" || !playlist.id) {
            throw new Error("Apple Music returned a playlist without an ID");
        }
        this.logger?.debug(`Apple Music created playlist ${playlist.id}`);
        return { id: playlist.id, name: playlist.attributes?.name ?? name };
    }

    async addTracksToPlaylist(playlistId: string, trackIds: readonly string[]): Promise<void> {
        await this.request("library", `/me/library/playlists/${encodeURIComponent(playlistId)}/tracks`, {
            data: trackIds.map(id => ({ id, type: "songs" })),
        });
        this.logger?.debug(`Apple Music added ${trackIds.length} tracks to ${playlistId}`);
    }

    private async request(
        target: "catalog" | "library",
        path: string,
        body?: object,
    ): Promise<Response> {
        const base = target === "catalog" ? this.strategy.catalogUrl : this.strategy.libraryUrl;
        const method = body === undefined ? "GET" : "POST";
        const started = Date.now();
        const response = await fetch(base + path, {
            method,
            headers: this.strategy.headers(this.credentials, target, body !== undefined),
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(30_000),
            redirect: "error",
        });
        const operation = `${method} ${path.split("?")[0]}`;
        this.logger?.debug(`Apple Music ${operation}: HTTP ${response.status} (${Date.now() - started} ms)`);
        if (response.ok) return response;

        await response.body?.cancel().catch(() => {});
        const message = `Apple Music ${operation} failed (HTTP ${response.status})`;
        if (method === "POST" && rejectedStatuses.has(response.status)) {
            throw new ProviderWriteRejectedError(message);
        }
        throw new Error(message);
    }
}

export function parseAppleConfig(config: unknown): AppleMusicConfig {
    const settings = readObject(config, "provider.apple");
    const tokens = readObject(settings.credentials, "provider.apple.credentials");
    const strategy = settings.strategy === undefined ? "old" : settings.strategy;
    if (strategy !== "old" && strategy !== "new") throw new Error('provider.apple.strategy must be "old" or "new"');

    const storefront = (settings.storefront === undefined
        ? "us"
        : readString(settings.storefront, "provider.apple.storefront")).toLowerCase();
    if (!/^[a-z]{2}$/.test(storefront)) throw new Error("provider.apple.storefront must be a two-letter country code");

    return { kind: "apple", credentials: {
        userToken: readString(tokens.userToken, "provider.apple.credentials.userToken"),
        mediaUserToken: readString(tokens.mediaUserToken, "provider.apple.credentials.mediaUserToken"),
    }, strategy, storefront };
}

function readObject(value: unknown, field: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object`);
    return value as Record<string, unknown>;
}

function readString(value: unknown, field: string): string {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
    return value.trim();
}

export interface AppleMusicConfig extends AppleApiOptions {
    kind: "apple";
    credentials: Credentials;
}

export function createAppleProvider(config: AppleMusicConfig, logger?: Logger): MusicProvider {
    return new AppleMusicProvider(config.credentials, config, logger);
}
