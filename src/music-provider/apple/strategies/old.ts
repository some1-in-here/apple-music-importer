import type { Strategy } from "../strategy.ts";

export const oldStrategy: Strategy = {
    catalogUrl: "https://amp-api.music.apple.com/v1",
    libraryUrl: "https://api.music.apple.com/v1",
    headers: ({ userToken, mediaUserToken }) => ({
        Authorization: `Bearer ${userToken}`,
        "Media-User-Token": mediaUserToken,
        Origin: "https://music.apple.com",
    }),
};
