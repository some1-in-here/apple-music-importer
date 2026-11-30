import { existsSync } from "node:fs";
import { Command, Option } from "commander";
import pino from "pino";
import pretty from "pino-pretty";
import { FsCacher, RamCacher } from "./cache/index.ts";
import type { CacherSnapshot } from "./cache/index.ts";
import { readConfig } from "./config.ts";
import { importConfiguredPlaylist } from "./import-from-config.ts";
import { UnconfirmedPlaylistCreationError, UnconfirmedTrackBatchError } from "./import-playlist.ts";
import type { ImportOptions, TrackBatchRecovery } from "./import-playlist.ts";
import type { Logger } from "./logger.ts";

interface CliOptions {
    configJsonPath?: string;
    playlistName?: string;
    resume?: string;
    resolvePending?: "applied" | "retry";
    resolveTrackBatch?: TrackBatchRecovery;
    retryPlaylistCreation?: boolean;
    createdPlaylistId?: string;
    verbose?: boolean;
}

let logger: Logger | undefined;
let saveActiveCache: (() => void) | undefined;

function createCliLogger(verbose: boolean): Logger {
    const format = { sync: true, translateTime: "SYS:standard", ignore: "pid,hostname" };
    return pino({ level: verbose ? "debug" : "info" }, pino.multistream([
        { level: "debug", stream: pretty({ ...format, colorize: true, destination: 2 }) },
        { level: "debug", stream: pretty({
            ...format,
            colorize: false,
            destination: pino.destination({ dest: "music-importer.log", sync: true, append: true }),
        }) },
    ]));
}

const command = new Command()
    .name("music-importer")
    .description("Import a local track list into an Apple Music playlist.")
    .allowExcessArguments(false)
    .option("--config-json-path <file>", "config file (defaults to ./data/config.json or ./config.json)")
    .option("--playlist-name <name>", "override the name for a new playlist")
    .option("--resume <directory>", "resume an import from its cache directory")
    .addOption(new Option("--resolve-pending <action>").choices(["applied", "retry"]).hideHelp())
    .addOption(new Option("--resolve-track-batch <action>", "resume after checking the last track batch")
        .choices(["retry", "confirm-added"]))
    .option("--retry-playlist-creation", "retry creating a playlist after verifying it was not created")
    .option("--created-playlist-id <id>", "use the ID of a playlist created during an interrupted import")
    .option("--verbose", "enable debug logging")
    .action(run);

async function run(options: CliOptions): Promise<void> {
    const log = createCliLogger(options.verbose ?? false);
    logger = log;
    const defaultConfig = existsSync("./config.json") && !existsSync("./data/config.json")
        ? "./config.json"
        : "./data/config.json";
    const config = readConfig(options.configJsonPath ?? defaultConfig, options.playlistName, log);
    const resumeDir = options.resume ?? config.resumeDir;
    const snapshot = resumeDir === undefined ? undefined : new FsCacher(resumeDir).getSnapshot();
    const recovery = readRecoveryOptions(options, snapshot);
    const ramCacher = new RamCacher(snapshot);
    const saveCache = () => {
        const fsCacher = FsCacher.fromCacherSnapshot(ramCacher, resumeDir);
        log.info(`Import state: ${fsCacher.folderPath}`);
    };
    saveActiveCache = saveCache;
    let result;
    try {
        result = await importConfiguredPlaylist(config, { cacher: ramCacher, ...recovery }, log);
    } catch (error) {
        reportError(error);
        process.exitCode = 1;
        return;
    } finally {
        saveActiveCache = undefined;
        saveCache();
    }
    log.info(`Import complete. Added: ${result.added}. Not found: ${result.notFound}.`);
}

/** Convert CLI flags, including the legacy flag, into a decision for a single stage. */
function readRecoveryOptions(
    options: CliOptions,
    snapshot?: CacherSnapshot,
): Pick<ImportOptions, "playlistCreationRecovery" | "trackBatchRecovery"> {
    const { createdPlaylistId, retryPlaylistCreation, resolveTrackBatch, resolvePending } = options;
    if ([createdPlaylistId !== undefined, retryPlaylistCreation, resolveTrackBatch, resolvePending].filter(Boolean).length > 1) {
        throw new Error("Specify only one recovery option");
    }
    if (createdPlaylistId !== undefined) {
        const playlistId = createdPlaylistId.trim();
        if (!playlistId) throw new Error("--created-playlist-id requires a non-empty ID");
        return { playlistCreationRecovery: { kind: "use-existing", playlistId } };
    }
    if (retryPlaylistCreation || (resolvePending === "retry" && snapshot?.playlistCreation?.status === "unconfirmed")) {
        return { playlistCreationRecovery: { kind: "retry" } };
    }
    if (resolveTrackBatch) return { trackBatchRecovery: resolveTrackBatch };
    if (resolvePending) return { trackBatchRecovery: resolvePending === "applied" ? "confirm-added" : "retry" };
    return {};
}

function reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    if (!logger) {
        console.error(message);
        return;
    }
    logger.error(message);
    if (error instanceof UnconfirmedPlaylistCreationError) {
        if (error.cause instanceof Error) logger.error(error.cause.message);
        logger.error("Check the library and resume with --created-playlist-id=ID or, if the playlist was never created, --retry-playlist-creation.");
    } else if (error instanceof UnconfirmedTrackBatchError) {
        if (error.cause instanceof Error) logger.error(error.cause.message);
        logger.error("Check the playlist and resume with --resolve-track-batch=confirm-added if the entire batch was added, or --resolve-track-batch=retry if none were added.");
    }
}

function exitAfterSaving(code: number): never {
    try {
        saveActiveCache?.();
    } catch (error) {
        reportError(error);
    }
    process.exit(code);
}

function exitAfterProcessError(error: unknown): never {
    reportError(error);
    exitAfterSaving(1);
}

process.on("uncaughtException", exitAfterProcessError);
process.on("unhandledRejection", exitAfterProcessError);
process.once("SIGINT", () => exitAfterSaving(130));
process.once("SIGTERM", () => exitAfterSaving(143));

void command.parseAsync().catch((error: unknown) => {
    reportError(error);
    process.exitCode = 1;
});
