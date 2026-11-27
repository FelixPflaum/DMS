import { readDBCSVtoMap } from "./dbcReader";
import { Logger } from "@/server/Logger";
import { queryDb } from "../database";
import type { ItemDataRow } from "../types";
import { getSetting, setSetting } from "../tableFunctions/settings";
import { getAllItems } from "../tableFunctions/itemData";
import { checkAndUpdateDb, downloadDbc, getCurrentDbcBuild, getListfileIcons } from "./dbcUtil";

async function update(logger: Logger, force: boolean): Promise<boolean> {
    logger.log("Getting current build number...");
    const { build: currentBuild, version } = await getCurrentDbcBuild("ItemSparse");
    logger.log("Current build is " + currentBuild);

    const settingResult = await getSetting("itemDbVersion");
    if (settingResult.isError) {
        logger.logError("Getting setting from DB failed.");
        process.exit(1);
    }
    if (!force && settingResult.row && parseInt(settingResult.row.svalue) >= currentBuild) {
        logger.log("Build is up to date.");
        return true;
    }
    logger.log("Installed build is " + (settingResult.row?.svalue ?? "none"));

    logger.log("Gettings ItemSparse data");
    const csvSparse = await downloadDbc("ItemSparse", version);

    logger.log("Gettings Item data");
    const csvItem = await downloadDbc("Item", version);

    let iconNames: Record<number, string>;
    try {
        iconNames = await getListfileIcons(logger);
    } catch (error) {
        logger.logError("Could not load listfile icon mappings: " + String(error));
        return false;
    }

    const csvMapItem = readDBCSVtoMap<{ ID: number; IconFileDataID: number }>(csvItem, "ID");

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
    return true;
}

export const checkAndUpdateItemDb = async (afterDbUpdate: boolean): Promise<void> => {
    await checkAndUpdateDb(new Logger("Item DB"), "itemDb", "itemforceupdate", update, afterDbUpdate);
};
