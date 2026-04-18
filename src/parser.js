export function parseSongs(text) {
    const lines = text.split("\n");
    console.log(`[parser] Total lines (incl. blanks): ${lines.length}`);
    const songs = lines.map(line => {
        const [artist, title] = line.split(" - ");
        return { artist, title };
    }).filter(Boolean);
    console.log(`[parser] Parsed ${songs.length} song entries`);
    const malformed = songs.filter(s => !s.artist || !s.title).length;
    if (malformed) {
        console.warn(`[parser] WARNING: ${malformed} entries have missing artist or title (blank lines or bad format)`);
    }
    return songs;
}