import {request} from "./request.js";

export async function findTrack(song, creds) {
    const query = encodeURIComponent(`${song.artist} ${song.title}`);

    const response = await request(
        `/catalog/us/search?term=${query}&types=songs&limit=1`,
        creds
    );

    if (!response.ok) {
        return {shouldStop: true, reason: response.statusText};
    }

    const json = await response.json();
    const trackIds = json.results?.songs?.data;
    if (!trackIds?.length) {
        // didn't find song
        return {shouldStop: false, trackId: null};
    }

    return {shouldStop: false, trackId: trackIds[0]};
}
