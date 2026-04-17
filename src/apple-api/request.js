const BASE_URL = "https://amp-api.music.apple.com/v1";

export async function request(path, { userToken, mediaUserToken }) {
    return fetch(BASE_URL + path, {
        headers: {
            Authorization: `Bearer ${userToken}`,
            "Media-User-Token": mediaUserToken,
            Origin: "https://music.apple.com"
        }
    });
}