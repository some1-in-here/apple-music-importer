
export async function addTracksToPlaylist(trackIds, credentials) {
    const body = {
        data: trackIds.map(id => ({
            id,
            type: "songs"
        }))
    };
    const url = `https://api.music.apple.com/v1/me/library/playlists/${credentials.playlistId}/tracks`;
    console.log(`[addTracksToPlaylist] POST ${url} with ${trackIds.length} tracks`);

    const start = Date.now();
    const result = await fetch(
        url,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${credentials.userToken}`,
                "Media-User-Token": credentials.mediaUserToken,
                Origin: "https://music.apple.com"
            },
            body: JSON.stringify(body)
        }
    );
    console.log(`[addTracksToPlaylist] <- ${result.status} ${result.statusText} (${Date.now() - start}ms)`);

    if (!result.ok) {
        const bodyText = await result.text().catch(() => "<unreadable>");
        console.error(`[addTracksToPlaylist] Error body: ${bodyText.slice(0, 1000)}`);
        throw new Error(`Failed to add songs to playlist:${credentials.playlistId}, httpErrorCode:${result.status}`);
    }

    console.log(`[addTracksToPlaylist] ${trackIds.length} songs added to the playlist:${credentials.playlistId}`);
}
