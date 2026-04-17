import { parseArgs } from "node:util";
import fs from "node:fs";
import {setTimeout} from "node:timers/promises";
import { parseSongs } from "./parser.js";
import {createPlaylist} from "./apple-api/create-playlist.js";
import {findTrack} from "./apple-api/find-track.js";
import {addTracksToPlaylist} from "./apple-api/add-tracks-to-playlist.js";
import {Cacher} from "./cache/cache.js";
import {restoreFoundTracks} from "./cache/restore-found-tracks.js";

main();

async function main() {
	console.log("Start execution...");
	const cacher = new Cacher();

	const options = {
		"config-json-path": {
			type: 'string',
		},
	};
	const { values } = parseArgs({options});

	const configurationRaw = fs.readFileSync(values["config-json-path"], "utf-8");
	const configuration = JSON.parse(configurationRaw);

	const songsPath = configuration["songsPath"];
	const credentials = configuration["credentials"];
	const previousOutputInfo = configuration["previousOutputInfo"];

	const songsRaw = fs.readFileSync(songsPath, "utf-8");
	const songs = parseSongs(songsRaw);

	let foundTracks;
	let lastProcessingTrack;
	if (previousOutputInfo) {
		const restored = await restoreFoundTracks(previousOutputInfo.dir);
		lastProcessingTrack = restored.lastFoundUserTrackId;
		foundTracks = restored.appleTrackIds;

		console.log(`Restored from ${previousOutputInfo.dir}. Recaching for current process...`);
		cacher.cacheFoundTracks(foundTracks, lastProcessingTrack);
	} else {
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
	for (; lastProcessingTrack < songs.length; lastProcessingTrack++) {
		const song = songs[lastProcessingTrack];
		/**
		 * try to protect against detecting abuse and getting "TOO MANY REQUESTS" error
		 */
		await setTimeout(1000);
		const result = await findTrack(song, credentials);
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

	if (!credentials.playlistId) {
		credentials.playlistId = await createPlaylist(credentials);
	}
	cacher.cachePlaylistId(credentials.playlistId);

	const limit = 100;
	for (let i = 0; i < foundTracks.length; i+=limit) {
		const sliceTracks = foundTracks.slice(i, i + limit);
		await addTracksToPlaylist(sliceTracks, credentials);
	}

	console.log(`Execution ended successfully. Count processed songs:${foundTracks.length}. Failed songs:${songs.length - foundTracks.length}`);
}
