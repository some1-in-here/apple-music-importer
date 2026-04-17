export function parseSongs(text) {
    return text.split("\n").map(line => {
        const [artist, title] = line.split(" - ");
        return { artist, title };
    }).filter(Boolean);
}