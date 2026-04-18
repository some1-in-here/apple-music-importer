const BASE_URL = "https://api.music.apple.com/v1";

export async function createPlaylist(creds) {
    const id = crypto.getRandomValues(new Uint16Array(1)).toString();
    const body = {
        attributes: {
            name: creds.playlistName || `Imported Playlist ${id}`,
            description: "Created by importer"
        }
    };
    const url = `${BASE_URL}/me/library/playlists`;
    console.log(`[createPlaylist] POST ${url} body=${JSON.stringify(body)}`);

    const start = Date.now();
    const res = await fetch(url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${creds.userToken}`,
            "Media-User-Token": creds.mediaUserToken,
            Origin: "https://music.apple.com"
        },
        body: JSON.stringify(body)
    });
    console.log(`[createPlaylist] <- ${res.status} ${res.statusText} (${Date.now() - start}ms)`);

    const rawText = await res.text();
    console.log(`[createPlaylist] Response body (first 1000 chars): ${rawText.slice(0, 1000)}`);

    let data;
    try {
        data = JSON.parse(rawText);
    } catch (err) {
        console.error(`[createPlaylist] Failed to parse JSON:`, err);
        throw new Error(`Failed to parse createPlaylist response: ${err.message}`);
    }

    const playlistId = data.data?.[0]?.id;

    if (!playlistId) {
        console.error(`[createPlaylist] No playlistId in response. Full data:`, JSON.stringify(data));
        throw new Error("Failed to create playlist");
    }

    console.log("[createPlaylist] Created playlist:", playlistId);

    return playlistId;
}
