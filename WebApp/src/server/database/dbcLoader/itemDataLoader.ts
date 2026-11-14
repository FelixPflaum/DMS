import { readDBCSVtoMap } from "./dbcReader";
import { Logger } from "@/server/Logger";
import { queryDb } from "../database";
import type { ItemDataRow } from "../types";
import { getSetting, setSetting } from "../tableFunctions/settings";
import { getAllItems } from "../tableFunctions/itemData";
import { getConfig } from "@/server/config";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const branch = (() => {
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

const urlItem = "https://wago.tools/db2/Item/csv?branch=" + branch;
const urlSparse = "https://wago.tools/db2/ItemSparse/csv?branch=" + branch;
const urlListfile = "https://github.com/wowdev/wow-listfile/releases/latest/download/community-listfile-withcapitals.csv";
const listfileCacheDir = join(process.cwd(), "cache");
const listfileCachePath = join(listfileCacheDir, "dms-web-community-listfile-withcapitals-v1.json");

type ListfileCache = {
    etag: string | null;
    lastModified: string | null;
    icons: Record<number, string>;
};

const isForceUpdateSet = (() => {
    for (const arg of process.argv) {
        if (arg == "itemforceupdate") return true;
    }
    return false;
})();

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

async function getListfileIcons(logger: Logger): Promise<Record<number, string>> {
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

async function getCurrentBuild() {
    const res = await fetch(urlSparse, { method: "HEAD" });
    const disp = res.headers.get("content-disposition");
    if (!disp) return false;
    const buildMatch = disp.match(/filename=".*?\.(\d+)\.csv/);
    if (!buildMatch) return false;
    const build = parseInt(buildMatch[1]);
    if (!build) return false;
    return build;
}

async function update(logger: Logger, force: boolean) {
    logger.log("Getting current build number...");
    const currentBuild = await getCurrentBuild();
    if (!currentBuild) {
        logger.logError("Can't get build for itemsparse file, canceling.");
        return;
    }
    logger.log("Current build is " + currentBuild);

    const settingResult = await getSetting("itemDbVersion");
    if (settingResult.isError) {
        logger.logError("Getting setting from DB failed.");
        process.exit(1);
    }
    if (!force && settingResult.row && parseInt(settingResult.row.svalue) >= currentBuild) {
        logger.log("Build is up to date.");
        return;
    }
    logger.log("Installed build is " + (settingResult.row?.svalue ?? "none"));

    logger.log("Gettings ItemSparse data");
    const sparseRes = await fetch(urlSparse);
    if (sparseRes.status !== 200) {
        logger.logError("Could not download ItemSparse data file.");
        return;
    }

    logger.log("Gettings Item data");
    const itemRes = await fetch(urlItem);
    if (itemRes.status !== 200) {
        logger.logError("Could not download Item data file.");
        return;
    }

    let iconNames: Record<number, string>;
    try {
        iconNames = await getListfileIcons(logger);
    } catch (error) {
        logger.logError("Could not load listfile icon mappings: " + String(error));
        return;
    }

    const csvItem = await itemRes.text();
    const csvMapItem = readDBCSVtoMap<{ ID: number; IconFileDataID: number }>(csvItem, "ID");

    const csvSparse = await sparseRes.text();
    const csvMapItemSparse = readDBCSVtoMap<{ ID: number; Display_lang: string; OverallQualityID: number }>(csvSparse, "ID");

    const dbItemsRes = await getAllItems();
    if (dbItemsRes.isError) {
        logger.logError("Getting items from DB failed.");
        process.exit(1);
    }

    logger.log(`Have ${csvMapItemSparse.size} items from file.`);
    logger.log(`Have ${dbItemsRes.rows.length} items from DB.`);

    const itemsToInsert: ItemDataRow[] = [];
    const itemsToUpdate: ItemDataRow[] = [];

    for (const newItemSparse of csvMapItemSparse.values()) {
        if (!newItemSparse.Display_lang) continue;

        const itemData = csvMapItem.get(newItemSparse.ID);
        if (!itemData) throw new Error("Item data for item missing! " + newItemSparse.ID);

        let itemIconName = itemData.IconFileDataID > 0 ? iconNames[itemData.IconFileDataID] : "";
        if (typeof itemIconName === "undefined") {
            itemIconName = "";
            logger.log(`Item icon ${itemData.IconFileDataID} not in listfile! ` + newItemSparse.ID);
        }

        let found = false;
        for (const oldItem of dbItemsRes.rows) {
            if (oldItem.itemId == newItemSparse.ID) {
                found = true;
                if (
                    oldItem.itemName != newItemSparse.Display_lang ||
                    oldItem.qualityId != newItemSparse.OverallQualityID ||
                    oldItem.iconName != itemIconName ||
                    oldItem.iconId != itemData.IconFileDataID
                ) {
                    itemsToUpdate.push({
                        itemId: newItemSparse.ID,
                        itemName: newItemSparse.Display_lang,
                        qualityId: newItemSparse.OverallQualityID,
                        iconName: itemIconName,
                        iconId: itemData.IconFileDataID,
                    });
                }
                break;
            }
        }
        if (!found)
            itemsToInsert.push({
                itemId: newItemSparse.ID,
                itemName: newItemSparse.Display_lang,
                qualityId: newItemSparse.OverallQualityID,
                iconName: itemIconName,
                iconId: itemData.IconFileDataID,
            });
    }

    logger.log(`Need to insert ${itemsToInsert.length} items and update ${itemsToUpdate.length} items...`);

    let count = 0;
    for (const iti of itemsToInsert) {
        count++;
        await queryDb(`INSERT INTO itemData (itemId, itemName, qualityId, iconName, iconId) VALUES (?, ?, ?, ?, ?);`, [
            iti.itemId,
            iti.itemName,
            iti.qualityId,
            iti.iconName,
            iti.iconId,
        ]);
        if (count % 2000 == 0) logger.log(`Inserted ${count} of ${itemsToInsert.length} items.`);
    }
    logger.log(`Inserted ${count} of ${itemsToInsert.length} items.`);

    count = 0;
    for (const itu of itemsToUpdate) {
        count++;
        await queryDb(`UPDATE itemData SET itemName=?, qualityId=?, iconName=?, iconId=? WHERE itemId=?;`, [
            itu.itemName,
            itu.qualityId,
            itu.iconName,
            itu.iconId,
            itu.itemId,
        ]);
        if (count % 2000 == 0) logger.log(`Updated ${count} of ${itemsToUpdate.length} items.`);
    }
    logger.log(`Updated ${count} of ${itemsToUpdate.length} items.`);

    const setRes = await setSetting("itemDbVersion", currentBuild.toString());
    if (setRes.isError) {
        logger.logError("Could not update itemDbVersion settings value to " + currentBuild);
        process.exit(1);
    }

    const setResTime = await setSetting("itemDbUpdated", Date.now().toString());
    if (setResTime.isError) {
        logger.logError("Could not update itemDbUpdated settings value to " + currentBuild);
        process.exit(1);
    }
}

export const checkAndUpdateItemDb = async (): Promise<void> => {
    const logger = new Logger("Item DB");

    const settingLastUpdateRes = await getSetting("itemDbLastCheck");
    if (settingLastUpdateRes.isError) {
        logger.logError("Getting setting itemDbLastCheck from DB failed.");
        process.exit(1);
    }

    if (!isForceUpdateSet) {
        const lastUpdate = settingLastUpdateRes.row ? parseInt(settingLastUpdateRes.row.svalue) : 0;
        const now = Date.now();
        if (now - lastUpdate < 3600 * 1000) {
            logger.log("Last update check recent, skipping.");
            setSetting("itemDbLastCheck", Date.now().toString());
            return;
        }
    }

    await update(logger, isForceUpdateSet);

    const setLastRes = await setSetting("itemDbLastCheck", Date.now().toString());
    if (setLastRes.isError) {
        logger.logError("Could not update itemDbLastCheck settings value to " + Date.now());
        process.exit(1);
    }

    logger.log("Item DB updated!");
};
