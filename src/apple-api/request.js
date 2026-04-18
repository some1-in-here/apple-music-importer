const BASE_URL = "https://amp-api.music.apple.com/v1";

export async function request(path, { userToken, mediaUserToken }) {
    const url = BASE_URL + path;
    console.log(`[request] GET ${url}`);
    const start = Date.now();
    const res = await fetch(url, {
        headers: {
            Authorization: `Bearer ${userToken}`,
            "Media-User-Token": mediaUserToken,
            Origin: "https://music.apple.com"
        }
    });
    console.log(`[request] <- ${res.status} ${res.statusText} (${Date.now() - start}ms) ${url}`);
    return res;
}