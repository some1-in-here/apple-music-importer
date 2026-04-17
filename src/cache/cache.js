import fs from "node:fs";


export class Cacher {

    static tmpFileOptions = {
        encoding: "utf-8",
        flag: "a+",
        mode: 0o666,
    };

    folderPath;

    constructor() {
        const timestamp = Date.now();
        const pid = process.pid;

        this.folderPath = `./tmp/${timestamp}/${pid}`;
        fs.mkdirSync(this.folderPath, {recursive:true});
        console.log(`See tmp files in:${this.folderPath}`)
    }

    cacheFoundTracks(foundTracks, index) {
        const json = JSON.stringify(foundTracks);
        fs.writeFileSync(`${this.folderPath}/found-tracks-${index}.json`, json, Cacher.tmpFileOptions);
        console.log(`Cached in ${this.folderPath}/found-tracks-${index}.json`);
    }

    cachePlaylistId(playlistId) {
        fs.writeFileSync(`${this.folderPath}/playlist.txt`, playlistId, Cacher.tmpFileOptions);
        console.log(`Cached in ${this.folderPath}/playlist.txt`);
    }
}