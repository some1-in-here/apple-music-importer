import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMusicProvider, parseMusicProviderConfig } from "../src/music-provider/index.ts";
import { readConfig } from "../src/config.ts";
import { parseTracks } from "../src/parser.ts";

test("JSON config validates exactly one provider and the playlist target", t => {
    const dir = mkdtempSync(join(tmpdir(), "apple-importer-config-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "config.json");
    writeFileSync(file, `{
        "songsPath": "songs.txt",
        "provider": { "apple": {
            "credentials": { "userToken": "developer", "mediaUserToken": "user" },
            "strategy": "new", "storefront": "DE"
        } },
        "playlist": { "id": "p.playlist" }
    }`);
    assert.deepEqual(readConfig(file).playlist, { id: "p.playlist" });
    assert.throws(() => readConfig(file, "New playlist"), /cannot be used with playlist.id/);

    const apple = { credentials: { userToken: "developer", mediaUserToken: "user" } };
    assert.deepEqual(readConfig(file).provider, { kind: "apple", ...apple, strategy: "new", storefront: "de" });
    for (const provider of [{}, { apple, spotify: {} }]) {
        writeFileSync(file, JSON.stringify({ songsPath: "songs.txt", provider }));
        assert.throws(() => readConfig(file), /exactly one music provider/);
    }
    writeFileSync(file, JSON.stringify({ songsPath: "songs.txt", provider: { spotify: {} } }));
    assert.throws(() => readConfig(file), /Unsupported music provider: spotify/);
    writeFileSync(file, JSON.stringify({ songsPath: "songs.txt", credentials: apple.credentials }));
    assert.throws(() => readConfig(file), /exactly one music provider/);

    writeFileSync(file, JSON.stringify({
        songsPath: "songs.txt", provider: { apple }, playlist: { id: "p.playlist", name: "Conflict" },
    }));
    assert.throws(() => readConfig(file), /Set either playlist.id or playlist.name/);

    writeFileSync(file, '{"songsPath":"songs.txt",}');
    assert.throws(() => readConfig(file), { name: "SyntaxError", message: /Invalid JSON/ });
    writeFileSync(file, '{ /* comment */ "songsPath":"songs.txt" }');
    assert.throws(() => readConfig(file), { name: "SyntaxError", message: /Invalid JSON/ });
});

test("the parser skips invalid lines and keeps the entire title", () => {
    assert.deepEqual(parseTracks(" Artist - Title - Live \r\n\r\nBad line\n"), [
        { artist: "Artist", title: "Title - Live" },
    ]);
});

for (const strategy of ["old", "new"] as const) {
    test(`Apple ${strategy} uses its own HTTP contract and keeps the first result`, async t => {
        const requests: { url: URL; init?: RequestInit }[] = [];
        const responses = [
            Response.json({ results: { songs: { data: [{ id: "first", attributes: { name: "Catalog Title", artistName: "Catalog Artist" } }, { id: "second" }] } } }),
            Response.json({ data: [{ id: "p.created", attributes: { name: "Playlist" } }] }, { status: 201 }),
            new Response(null, { status: 204 }),
        ];
        t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
            requests.push({ url: new URL(String(input)), init });
            const response = responses.shift();
            assert.ok(response);
            return response;
        });
        const client = createMusicProvider(parseMusicProviderConfig({
            apple: {
                credentials: { userToken: "developer", mediaUserToken: "user" },
                ...(strategy === "new" ? { strategy, storefront: "DE" } : {}),
            },
        }));
        const track = { artist: "Artist", title: "Title" };
        assert.deepEqual(await client.findTrack(track), { track: { title: "Catalog Title", artist: "Catalog Artist" }, id: "first" });
        assert.deepEqual(await client.createPlaylist("Playlist"), { id: "p.created", name: "Playlist" });
        await client.addTracksToPlaylist("p.created", ["first"]);
        assert.equal(requests[0].url.hostname, strategy === "old" ? "amp-api.music.apple.com" : "api.music.apple.com");
        assert.equal(requests[0].url.searchParams.get("limit"), "1");
        assert.equal(requests[0].url.pathname, strategy === "old" ? "/v1/catalog/us/search" : "/v1/catalog/de/search");
        assert.equal(requests[1].url.hostname, "api.music.apple.com");

        const headers = new Headers(requests[2].init?.headers);
        assert.equal(headers.get("Authorization"), "Bearer developer");
        assert.equal(headers.get(strategy === "old" ? "Media-User-Token" : "Music-User-Token"), "user");
        assert.equal(headers.get("Content-Type"), strategy === "old" ? null : "application/json");
        assert.deepEqual(JSON.parse(String(requests[2].init?.body)), { data: [{ id: "first", type: "songs" }] });
    });
}
