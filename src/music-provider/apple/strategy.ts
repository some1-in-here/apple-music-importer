export interface Credentials {
    userToken: string;
    mediaUserToken: string;
}

export interface Strategy {
    catalogUrl: string;
    libraryUrl: string;
    headers(credentials: Credentials, request: "catalog" | "library", hasBody: boolean): HeadersInit;
}
