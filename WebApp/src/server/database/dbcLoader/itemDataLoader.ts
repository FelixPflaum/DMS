import { Logger } from "@/server/Logger";
import { queryDb } from "../database";
import type { ItemDataRow } from "../types";
import { getAllItems } from "../tableFunctions/itemData";
import { getCurrentDbcBuild, getListfileIcons, loadDbc } from "./dbcUtil";

export async function updateItemDb(): Promise<void> {
    const logger = new Logger("Item DB");
    logger.log("Getting current build number...");
    const { build: currentBuild, version } = await getCurrentDbcBuild("ItemSparse");
    logger.log("Current build is " + currentBuild);

    const csvMapItemSparse = await loadDbc<{ ID: number; Display_lang: string; OverallQualityID: number }>(
        "ItemSparse",
        version,
        ["ID", "Display_lang", "OverallQualityID"]
    );
    const csvMapItem = await loadDbc<{ ID: number; IconFileDataID: number }>("Item", version, ["ID", "IconFileDataID"]);
    const iconNames = await getListfileIcons(logger, true);

    const dbItemsRes = await getAllItems();
    if (dbItemsRes.isError) throw new Error("Getting items from DB failed.");
    const existingItems = new Map(dbItemsRes.rows.map((item) => [item.itemId, item]));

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

        const item: ItemDataRow = {
            itemId: newItemSparse.ID,
            itemName: newItemSparse.Display_lang,
            qualityId: newItemSparse.OverallQualityID,
            iconName: itemIconName,
            iconId: itemData.IconFileDataID,
        };
        const oldItem = existingItems.get(item.itemId);
        if (!oldItem) {
            itemsToInsert.push(item);
        } else if (
            oldItem.itemName != item.itemName ||
            oldItem.qualityId != item.qualityId ||
            oldItem.iconName != item.iconName ||
            oldItem.iconId != item.iconId
        ) {
            itemsToUpdate.push(item);
        }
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

    await queryDb(
        `INSERT INTO settings (skey, svalue) VALUES ('itemDbVersion', ?), ('itemDbUpdated', ?)
         ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)`,
        [currentBuild.toString(), Date.now().toString()]
    );
}
