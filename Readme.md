# Music Importer

Import a list of songs from a text file into a music playlist. Apple Music is currently supported.

## Installation

Install Node.js 24 or newer and pnpm, then run:

```sh
git clone --branch improvements https://github.com/some1-in-here/apple-music-importer.git
cd apple-music-importer
pnpm install --frozen-lockfile

# check existing parameters
pnpm start --help
```

## Preparation

Create a `data` folder. Copy [config.example.json](example/config.example.json) to `data/config.json` and [songs.example.txt](example/songs.example.txt) to `data/songs.txt`:
```sh
mkdir -p data
cp ./example/config.example.json ./data/config.json
cp ./example/songs.example.txt ./data/songs.txt
```

Edit `data/songs.txt`. Put one song per line in `Artist - Title` format. In `data/config.json`, set `playlist.name` for a new playlist or replace it with `playlist.id` to add songs to an existing one.

Configure exactly one provider under `provider`. Empty configurations, multiple providers and unsupported provider names are rejected before the import begins. Apple-specific credentials and settings belong under `provider.apple`. The old top-level `credentials` and `appleApi` fields are no longer supported.

## Supported music providers

<details open>
<summary><b>Apple Music</b></summary>

1. Sign in to [Apple Music](https://music.apple.com) in your browser.<br>
2. Open Developer Tools → **Network**, then reload the page. Select a request to `amp-api.music.apple.com` or `api.music.apple.com` and open **Headers → Request Headers**.<br>
3. Copy the value of `Authorization` without the `Bearer ` prefix into `provider.apple.credentials.userToken` in `data/config.json`.<br>
![Authorization header in the Network tab](example/bearer-token.example.png)
4. Copy the value of `Media-User-Token` into `provider.apple.credentials.mediaUserToken`.
![Media-User-Token header in the Network tab](example/media-user-token.example.png)

</details>

## Run the import

```sh
pnpm start
```

If interrupted, resume with `pnpm start --resume=./tmp/import-XXXXXX` using the path printed by the importer.

If the outcome is unknown, check the selected music service before retrying:

- **Playlist creation** — use `--created-playlist-id=ID` if it exists, or `--retry-playlist-creation` if it does not.
- **Adding tracks** — use `--resolve-track-batch=confirm-added` if the whole batch was added, or `--resolve-track-batch=retry` if none were added.

## Import state

The CLI loads a snapshot into RAM and writes it back when the import finishes or a handled interruption occurs. It does not write checkpoints to disk during normal execution. Forced termination or power loss can lose progress; inspect the selected music service before resuming after such an event.

The current state format is version 5; older snapshots are not supported. You may manually edit the search track IDs in `state.json`, including appending provider IDs. Preserve the already confirmed prefix and any unconfirmed batch's range and contents. The importer trusts the input and saved destination, and does not lock files. Do not run two imports using the same snapshot at once.

For library consumers, `MusicProvider.addTracksToPlaylist` resolves when the whole logical batch is accepted; `ProviderWriteRejectedError` means no changes were applied. Other errors leave the outcome unconfirmed, potentially including partial application. Inspect the playlist and edit the snapshot explicitly if a batch was partially applied.

## License

[MIT](LICENSE)
