const BASE_URL = "https://api.music.apple.com/v1";

export async function createPlaylist(creds) {
    const id = crypto.getRandomValues(new Uint16Array(1)).toString();
    const body = {
        attributes: {
            name: creds.playlistName || `Imported Playlist ${id}`,
            description: "Created by importer"
        }
    };

    const res = await fetch(`${BASE_URL}/me/library/playlists`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${creds.userToken}`,
            "Media-User-Token": creds.mediaUserToken,
            Origin: "https://music.apple.com"
        },
        body: JSON.stringify(body)
    });

    const data = await res.json();

    const playlistId = data.data?.[0]?.id;

    if (!playlistId) {
        throw new Error("Failed to create playlist");
    }

    console.log("Created playlist:", playlistId);

    return playlistId;
}
