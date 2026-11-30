import type { Strategy } from "../strategy.ts";

const apiUrl = "https://api.music.apple.com/v1";

export const newStrategy: Strategy = {
    catalogUrl: apiUrl,
    libraryUrl: apiUrl,
    headers: ({ userToken, mediaUserToken }, request, hasBody) => ({
        Authorization: `Bearer ${userToken}`,
        ...(request === "library" ? { "Music-User-Token": mediaUserToken } : {}),
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
    }),
};
