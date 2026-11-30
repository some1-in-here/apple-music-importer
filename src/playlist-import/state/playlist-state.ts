export interface PlaylistReference {
    readonly id: string;
    readonly name?: string;
}

export type PlaylistState =
    | { readonly kind: "unselected"; readonly requestedName?: string }
    | { readonly kind: "creation-unconfirmed"; readonly requestedName: string }
    | { readonly kind: "selected"; readonly playlist: PlaylistReference; readonly confirmedTrackCount: number }
    | { readonly kind: "append-unconfirmed"; readonly playlist: PlaylistReference; readonly confirmedTrackCount: number; readonly endExclusive: number };
