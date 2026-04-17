
export async function addTracksToPlaylist(trackIds, credentials) {
    const body = {
        data: trackIds.map(id => ({
            id,
            type: "songs"
        }))
    };

    const result = await fetch(
        `https://api.music.apple.com/v1/me/library/playlists/${credentials.playlistId}/tracks`,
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

    if (!result.ok) {
        throw new Error(`Failed to add songs to playlist:${credentials.playlistId}, httpErrorCode:${result.status}`);
    }

    console.log(`${trackIds.length} songs added to the playlist:${credentials.playlistId}`);
}
