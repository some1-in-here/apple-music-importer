import {request} from "./request.js";

export async function findTrack(song, creds) {
    const term = `${song.artist} ${song.title}`;
    console.log(`[findTrack] Searching term: "${term}"`);
    const query = encodeURIComponent(term);

    const response = await request(
        `/catalog/us/search?term=${query}&types=songs&limit=1`,
        creds
    );

    if (!response.ok) {
        const bodyText = await response.text().catch(() => "<unreadable>");
        console.error(`[findTrack] Non-OK response: ${response.status} ${response.statusText}. Body: ${bodyText.slice(0, 500)}`);
        return {shouldStop: true, reason: response.statusText};
    }

    const json = await response.json();
    const trackIds = json.results?.songs?.data;
    if (!trackIds?.length) {
        console.log(`[findTrack] No match for "${term}"`);
        return {shouldStop: false, trackId: null};
    }

    console.log(`[findTrack] Match: id=${trackIds[0].id} name="${trackIds[0].attributes?.name}" artist="${trackIds[0].attributes?.artistName}"`);
    return {shouldStop: false, trackId: trackIds[0]};
}
