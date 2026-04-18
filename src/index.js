import { parseArgs } from "node:util";
import fs from "node:fs";
import {setTimeout} from "node:timers/promises";
import { parseSongs } from "./parser.js";
import {createPlaylist} from "./apple-api/create-playlist.js";
import {findTrack} from "./apple-api/find-track.js";
import {addTracksToPlaylist} from "./apple-api/add-tracks-to-playlist.js";
import {Cacher} from "./cache/cache.js";
import {restoreFoundTracks} from "./cache/restore-found-tracks.js";

process.on("unhandledRejection", (err) => {
	console.error("[process] unhandledRejection:", err);
	process.exit(1);
});
process.on("uncaughtException", (err) => {
	console.error("[process] uncaughtException:", err);
	process.exit(1);
});

main().catch((err) => {
	console.error("[main] Fatal error:", err);
	process.exit(1);
});

async function main() {
	console.log("[main] Start execution...");
	console.log("[main] argv:", process.argv);
	console.log("[main] cwd:", process.cwd());
	const cacher = new Cacher();

	const options = {
		"config-json-path": {
			type: 'string',
		},
		"playlist-name": {
			type: 'string',
		},
	};
	console.log("[main] Parsing CLI args...");
	const { values } = parseArgs({options});
	console.log("[main] Parsed values:", values);

	if (!values["config-json-path"]) {
		throw new Error("Missing required --config-json-path argument");
	}

	console.log(`[main] Reading config from: ${values["config-json-path"]}`);
	const configurationRaw = fs.readFileSync(values["config-json-path"], "utf-8");
	const configuration = JSON.parse(configurationRaw);
	console.log("[main] Config keys:", Object.keys(configuration));

	const songsPath = configuration["songsPath"];
	const credentials = configuration["credentials"];
	const previousOutputInfo = configuration["previousOutputInfo"];

	let playlistNameSource;
	if (values["playlist-name"]) {
		credentials.playlistName = values["playlist-name"];
		playlistNameSource = "cli";
	} else if (credentials?.playlistName) {
		playlistNameSource = "config";
	} else {
		playlistNameSource = "default-random";
	}
	console.log(`[main] playlistName: ${credentials?.playlistName ?? "<will use default random>"} (source: ${playlistNameSource})`);
	console.log(`[main] songsPath: ${songsPath}`);
	console.log(`[main] credentials present: ${!!credentials}, keys: ${credentials ? Object.keys(credentials) : "none"}`);
	console.log(`[main] userToken length: ${credentials?.userToken?.length ?? 0}, mediaUserToken length: ${credentials?.mediaUserToken?.length ?? 0}`);
	console.log(`[main] playlistId (from config): ${credentials?.playlistId ?? "none (will create)"}`);
	console.log(`[main] previousOutputInfo: ${previousOutputInfo ? JSON.stringify(previousOutputInfo) : "none"}`);

	console.log(`[main] Reading songs file...`);
	const songsRaw = fs.readFileSync(songsPath, "utf-8");
	console.log(`[main] Raw songs byte length: ${songsRaw.length}`);
	const songs = parseSongs(songsRaw);
	console.log(`[main] Parsed ${songs.length} songs. First 3:`, songs.slice(0, 3));

	let foundTracks;
	let lastProcessingTrack;
	if (previousOutputInfo) {
		console.log(`[main] Restoring from ${previousOutputInfo.dir}...`);
		const restored = await restoreFoundTracks(previousOutputInfo.dir);
		lastProcessingTrack = restored.lastFoundUserTrackId;
		foundTracks = restored.appleTrackIds;
		console.log(`[main] Restored ${foundTracks.length} tracks, lastFoundUserTrackId=${lastProcessingTrack}`);

		console.log(`[main] Recaching for current process...`);
		cacher.cacheFoundTracks(foundTracks, lastProcessingTrack);
	} else {
		console.log(`[main] No previousOutputInfo. Starting fresh.`);
		lastProcessingTrack = 0;
		foundTracks = [];
	}

	/**
	 * count fails in a row to start logging warnings
	 * @type {number}
	 */
	const failsCountInRaw = 10;
	let currentFailsCount = 0;
	/**
	 * count found songs to write into file separately
	 * @type {number}
	 */
	const cacheLimit = 100;
	let tracks2cache = [];
	console.log(`[main] Beginning track lookup loop. lastProcessingTrack=${lastProcessingTrack}, total songs=${songs.length}`);
	for (; lastProcessingTrack < songs.length; lastProcessingTrack++) {
		const song = songs[lastProcessingTrack];
		console.log(`[main] [${lastProcessingTrack + 1}/${songs.length}] Looking up:`, song);
		/**
		 * try to protect against detecting abuse and getting "TOO MANY REQUESTS" error
		 */
		await setTimeout(1000);
		const result = await findTrack(song, credentials);
		console.log(`[main] [${lastProcessingTrack + 1}/${songs.length}] findTrack result:`, {shouldStop: result.shouldStop, trackId: result.trackId?.id ?? null, reason: result.reason});
		if (result.shouldStop) {
			// cache last found tracks before throwing an error
			if (tracks2cache.length) {
				cacher.cacheFoundTracks(
					tracks2cache,
					// `lastProcessingTrack-1`, т.к. импорт текущего трека провалился
					lastProcessingTrack - 1
				);
				foundTracks.push(...tracks2cache);
				tracks2cache.length = 0;
			}
			throw new Error(`Stop execution due to Apple's API returned error: ${result.reason}`);
		}
		const trackId = result.trackId;
		if (trackId) {
			tracks2cache.push(trackId.id);
			currentFailsCount = 0;
		} else {
			currentFailsCount++;
			if (currentFailsCount >= failsCountInRaw) {
				/**
				 * apple stopped to answer to us, due to:
				 * - detecting abuse and returning "TOO MANY REQUESTS" error
				 * - user's token has been revoked
				 * - unknown error(maybe api changed, because this program wasn't updated for a long time)
				 */
				console.warn(`Cannot find ${currentFailsCount} song in a row`);

				if (currentFailsCount >= failsCountInRaw * 10) {
					console.log("Try to add `previousOutputInfo` into config.json for the next execution");
					throw new Error(`Failed to find ${currentFailsCount} songs in a row, cannot proceed execution...`);
				}
			}
			continue;
		}

		if (tracks2cache.length >= cacheLimit) {
			cacher.cacheFoundTracks(tracks2cache, lastProcessingTrack);
			foundTracks.push(...tracks2cache);
			tracks2cache.length = 0;
		}
	}
	if (tracks2cache.length) {
		cacher.cacheFoundTracks(tracks2cache, lastProcessingTrack);
		foundTracks.push(...tracks2cache);
		tracks2cache.length = 0;
	}

	console.log(`[main] Track lookup loop complete. foundTracks.length=${foundTracks.length}`);

	if (!credentials.playlistId) {
		console.log(`[main] No playlistId in credentials. Creating new playlist...`);
		credentials.playlistId = await createPlaylist(credentials);
		console.log(`[main] Created playlistId=${credentials.playlistId}`);
	} else {
		console.log(`[main] Using existing playlistId=${credentials.playlistId}`);
	}
	cacher.cachePlaylistId(credentials.playlistId);

	const limit = 100;
	console.log(`[main] Adding ${foundTracks.length} tracks to playlist in batches of ${limit}...`);
	for (let i = 0; i < foundTracks.length; i+=limit) {
		const sliceTracks = foundTracks.slice(i, i + limit);
		console.log(`[main] Batch ${Math.floor(i / limit) + 1}: adding ${sliceTracks.length} tracks (indices ${i}-${i + sliceTracks.length - 1})`);
		await addTracksToPlaylist(sliceTracks, credentials);
	}

	console.log(`[main] Execution ended successfully. Count processed songs:${foundTracks.length}. Failed songs:${songs.length - foundTracks.length}`);
}
