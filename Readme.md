# Music Importer

Import a list of songs from a text file into an Apple Music playlist.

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

## Supported music providers

<details open>
<summary><b>Apple Music</b></summary>

1. Sign in to [Apple Music](https://music.apple.com) in your browser.<br>
2. Open Developer Tools → **Network**, then reload the page. Select a request to `amp-api.music.apple.com` or `api.music.apple.com` and open **Headers → Request Headers**.<br>
3. Copy the value of `Authorization` without the `Bearer ` prefix into `credentials.userToken` in `data/config.json`.<br>
![Authorization header in the Network tab](example/bearer-token.example.png)
4. Copy the value of `Media-User-Token` into `credentials.mediaUserToken`.
![Media-User-Token header in the Network tab](example/media-user-token.example.png)

</details>

## Run the import

```sh
pnpm start
```

If interrupted, resume with `pnpm start --resume=./tmp/import-XXXXXX` using the path printed by the importer.

If the outcome is unknown, check Apple Music before retrying:

- **Playlist creation** — use `--created-playlist-id=ID` if it exists, or `--retry-playlist-creation` if it does not.
- **Adding tracks** — use `--resolve-track-batch=confirm-added` if the whole batch was added, or `--resolve-track-batch=retry` if none were added.

## License

[MIT](LICENSE)
