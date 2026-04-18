# Apple Music Importer

Apple Music Importer is a tool designed to import music from local text file into Apple Music.

## Disclaimer

This tool was developed for personal use and is not officially supported. Functionality is not guaranteed, and the author assumes no responsibility for any issues or damages resulting from its use. Use it at your own discretion.

## Limitations

Some songs cannot be found on Apple Music, so these won't be imported. 

## Installation

Follow the steps below to install:

1. install `node js`;
2. clone repository via `git clone <url>` command;
```sh
git clone https://github.com/some1-in-here/Apple-Music-Importer.git
cd Apple-Music-Importer
```

## Preparation
To start using a program you should prepare `config.json` file to allow the script to access Apple Music API. 
Open `config.json` and change needed options:
* `songsPath` - **required** option to provide a path to your songs you want to import into Apple Music.
* `credentials` - **required** option to access Apple Music API. These options can be retrieved from https://music.apple.com. See [here](Steps to Retrieve API Headers). Have to contain:
    - `userToken` - **required** field;
    - `mediaUserToken` - **required** field.
* `playlistId` - **optional** field. You can set existing Apple Music's playlist ID to add the abovementioned songs into this playlist.
* `playlistName` - **optional** field inside `credentials`. Name for the new playlist. Can also be passed via the `--playlist-name` CLI flag, which takes precedence over this config value. If neither is set, a name like `Imported Playlist <random>` is used.
* `previousOutputInfo` - **optional** field. This field needed when, for some reason, the program stopped, with error or due to user command(sigint/sigterm/etc...). If you provide this field - the script will start the execution and restore its state via provided path. Example path: `./tmp/timstamp/pid/`;

#### Steps to Retrieve API Headers

1. Open [Apple Music](https://music.apple.com) in a web browser(It's better to use Google Chrome to find them easier).
2. Open Developer Tools and navigate to the **Network** tab.
3. Find `Bearer` header and place it into `config.json -> credentials -> userToken` **excluding** `Bearer` word. ![Example of getting Bearer token](./example/bearer-token-example.png)
4. Find `Media-User-Token` header and place it into `config.json -> credentials -> mediaUserToken`. ![Example of getting Media-User-Token header](./example/media-user-token-example.png)


## Usage

```sh
node ./src/index.js --config-json-path=./config.json
```

Optionally provide a playlist name via CLI (overrides `credentials.playlistName` from the config):

```sh
node ./src/index.js --config-json-path=./config.json --playlist-name="Melodic Metal"
```


## License

This project is licensed under the MIT License. See the [LICENSE](./LICENSE) file for details.