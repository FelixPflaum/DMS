import type { Logger } from "@/server/Logger";
import { getConfig } from "@/server/config";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { getSetting, setSetting } from "../tableFunctions/settings";
import { readDBCSVtoMap } from "./dbcReader";

export const dbcBranch = (() => {
    switch (getConfig().itemDataVersion) {
        case "classic_era":
            return "wow_classic_era";
        case "anniversary":
            return "wow_anniversary";
        case "forever":
            return "wowf";
        default:
            throw new Error("Invalid config item data version: " + getConfig().itemDataVersion);
    }
})();

const urlListfile = "https://github.com/wowdev/wow-listfile/releases/latest/download/community-listfile-withcapitals.csv";
const listfileCacheDir = join(process.cwd(), "cache");
const listfileCachePath = join(listfileCacheDir, "dms-web-community-listfile-withcapitals-v1.json");

type ListfileCache = {
    etag: string | null;
    lastModified: string | null;
    icons: Record<number, string>;
};

function getIconsFromListfile(listfile: string, logger: Logger): Record<number, string> {
    const icons: Record<number, string> = {};
    let count = 0;
    for (const line of listfile.split(/\r?\n/)) {
        const match = line.trim().match(/^(\d+);interface[\\/]icons[\\/]([^\\/]+)\.blp$/i);
        if (match) {
            icons[Number(match[1])] = match[2];
            count++;
        }
    }
    if (count === 0) throw new Error("Listfile contains no icon mappings.");
    logger.log("Loaded " + count + " listfile icon mappings.");
    return icons;
}

async function loadListfileIcons(logger: Logger): Promise<Record<number, string>> {
    let cache: ListfileCache | undefined;
    try {
        const parsed = JSON.parse(await readFile(listfileCachePath, "utf8")) as ListfileCache;
        if (
            (parsed.etag === null || typeof parsed.etag === "string") &&
            (parsed.lastModified === null || typeof parsed.lastModified === "string") &&
            parsed.icons &&
            typeof parsed.icons === "object" &&
            !Array.isArray(parsed.icons) &&
            Object.keys(parsed.icons).length > 0 &&
            Object.entries(parsed.icons).every(
                ([id, name]) => /^\d+$/.test(id) && typeof name === "string" && name.length > 0
            )
        ) {
            cache = parsed;
        }
    } catch {
        // Missing or invalid caches are replaced by a fresh download.
    }

    const headers: Record<string, string> = {};
    if (cache?.etag) headers["If-None-Match"] = cache.etag;
    else if (cache?.lastModified) headers["If-Modified-Since"] = cache.lastModified;

    logger.log("Checking listfile for updates...");
    const response = await fetch(urlListfile, { headers });
    if (response.status === 304 && cache) {
        logger.log("Listfile is up to date; using cached icon mappings.");
        return cache.icons;
    }
    if (response.status !== 200) throw new Error("Could not download listfile: HTTP " + response.status);

    const icons = getIconsFromListfile(await response.text(), logger);
    const updatedCache: ListfileCache = {
        etag: response.headers.get("etag"),
        lastModified: response.headers.get("last-modified"),
        icons,
    };
    // Keep the mappings and their validators together, replacing the cache only after a complete write.
    const temporaryPath = listfileCachePath + "." + randomUUID();
    await mkdir(listfileCacheDir, { recursive: true });
    await writeFile(temporaryPath, JSON.stringify(updatedCache), "utf8");
    await rename(temporaryPath, listfileCachePath);
    return icons;
}

// Manual item updates can revalidate the cached listfile without restarting the server.
let listfileIcons: Promise<Record<number, string>> | undefined;

export function getListfileIcons(logger: Logger, refresh = false): Promise<Record<number, string>> {
    if (refresh || !listfileIcons) {
        listfileIcons = loadListfileIcons(logger).catch((error: unknown) => {
            listfileIcons = undefined;
            throw error;
        });
    }
    return listfileIcons;
}

// These are the locales offered by Wago's DB2 locale selector.
export const dbcLocales = ["enUS", "deDE", "esES", "esMX", "frFR", "itIT", "koKR", "ptBR", "ruRU", "zhCN", "zhTW"] as const;

export type DbcBuild = { version: string; build: number };

export function getDbcUrl(table: string, version?: string, locale = "enUS"): string {
    const url = new URL(`https://wago.tools/db2/${table}/csv`);
    if (version) url.searchParams.set("build", version);
    else url.searchParams.set("branch", dbcBranch);
    url.searchParams.set("locale", locale);
    return url.toString();
}

export async function getCurrentDbcBuild(table: string): Promise<DbcBuild> {
    const response = await fetch(getDbcUrl(table), { method: "HEAD" });
    if (response.status !== 200) throw new Error(`Could not check ${table} build: HTTP ${response.status}`);
    const match = response.headers.get("content-disposition")?.match(/\.(\d+\.\d+\.\d+\.(\d+))\.csv/);
    if (!match) throw new Error(`Could not read ${table} build from content-disposition`);
    return { version: match[1], build: Number(match[2]) };
}

export async function downloadDbc(table: string, version: string, locale = "enUS"): Promise<string> {
    const response = await fetch(getDbcUrl(table, version, locale));
    if (response.status !== 200) throw new Error(`Could not download ${table} (${locale}): HTTP ${response.status}`);
    return response.text();
}

export async function loadDbc<T extends object>(
    table: string,
    version: string,
    requiredColumns: (keyof T & string)[],
    locale = "enUS"
): Promise<Map<number, T>> {
    const csv = await downloadDbc(table, version, locale);
    const headers = csv
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/, 1)[0]
        .split(",");
    for (const column of requiredColumns) {
        if (!headers.includes(column)) throw new Error(`${table} (${locale}) is missing column ${column}`);
    }
    const rows = readDBCSVtoMap<T>(csv, "ID");
    if (!rows.size) throw new Error(`${table} (${locale}) contains no data`);
    return rows;
}

export async function checkAndUpdateDb(
    logger: Logger,
    settingPrefix: string,
    forceArgument: string,
    update: (logger: Logger, force: boolean) => Promise<boolean>,
    forceUpdate = false
): Promise<void> {
    const force = forceUpdate || process.argv.includes(forceArgument);
    const lastCheckKey = settingPrefix + "LastCheck";
    const lastCheck = await getSetting(lastCheckKey);
    if (lastCheck.isError) throw new Error(`Could not read ${lastCheckKey}`);
    if (!force && Date.now() - Number(lastCheck.row?.svalue ?? 0) < 3600 * 1000) {
        logger.log("Last update check recent, skipping.");
        return;
    }

    try {
        if (!(await update(logger, force))) return;
    } catch (error) {
        logger.logError("Data update failed; keeping the installed build.", error);
        return;
    }
    const result = await setSetting(lastCheckKey, Date.now().toString());
    if (result.isError) throw new Error(`Could not update ${lastCheckKey}`);
    logger.log("DB check complete.");
}
