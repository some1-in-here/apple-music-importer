import fs from "node:fs";
import path from "node:path";

export async function restoreFoundTracks(dir) {
	const appleTrackIds = [];
	let lastFoundUserTrackId;

	// "found-tracks-${NUMBER}.json"
	const targetCommonFileName = "found-tracks-";
	const fileNames = fs.readdirSync(dir).filter((fileName) => {
		return fileName.includes(targetCommonFileName);
	}).sort((item1, item2) => {
		const userTrackId1 = item1.replace(targetCommonFileName, "").replace(".json", "");
		const userTrackId2 = item2.replace(targetCommonFileName, "").replace(".json", "");
		return userTrackId1 - userTrackId2;
	});
	for (const fileName of fileNames) {
		if (!fileName.includes(targetCommonFileName)) {
			continue;
		}
		const filePath = path.join(dir, fileName);
		const prevSongsRaw = fs.readFileSync(filePath, "utf-8");
		const prevSongsArr = JSON.parse(prevSongsRaw);
		appleTrackIds.push(...prevSongsArr);

	}

	lastFoundUserTrackId = fileNames[fileNames.length - 1].replace(targetCommonFileName, "").replace(".json", "");
	return {
		appleTrackIds,
		// songId relative to user's provided songs.txt file
		lastFoundUserTrackId: parseInt(lastFoundUserTrackId),
	};
}