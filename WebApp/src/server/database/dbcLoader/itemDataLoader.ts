import { createHash } from "node:crypto";
import { Logger } from "@/server/Logger";
import { queryDb } from "../database";
import type { ItemDataRow } from "../types";
import { getAllItems } from "../tableFunctions/itemData";
import { dbcBranch, getCurrentDbcBuild, getListfileIcons, loadDbc } from "./dbcUtil";

type WowSimsItem = { id: number; name: string; icon?: string; quality?: number };

const getForeverData = async (
    logger: Logger,
    existingItems: Map<number, ItemDataRow>,
    addItem: (item: ItemDataRow) => void
) => {
    const wowsimsdb = "https://raw.githubusercontent.com/wowsims/forever/refs/heads/master/assets/database/db.json";
    const response = await fetch(wowsimsdb);
    if (!response.ok) throw new Error("Could not download WoWSims database: HTTP " + response.status);

    const json = await response.text();
    const db: { items: WowSimsItem[]; itemIcons?: WowSimsItem[] } = JSON.parse(json);
    if (!Array.isArray(db.items) || !db.items.length) throw new Error("Missing WoWSims items.");

    // The separate itemIcons list includes consumables. Prefer full item records on overlap.
    const items = new Map(db.itemIcons?.map((item) => [item.id, item]));
    for (const item of db.items) items.set(item.id, item);
    logger.log(`Have ${items.size} items from WoWSims.`);

    for (const { id, name, icon, quality } of items.values()) {
        if (!Number.isSafeInteger(id) || id <= 0 || typeof name !== "string" || !name.trim()) {
            throw new Error("Invalid WoWSims item: " + id);
        }
        const oldItem = existingItems.get(id);
        const iconName = icon || oldItem?.iconName || "inv_misc_questionmark";
        addItem({
            itemId: id,
            itemName: name,
            qualityId: quality ?? oldItem?.qualityId ?? 1,
            iconName,
            iconId: oldItem?.iconName.toLowerCase() === iconName.toLowerCase() ? oldItem.iconId : 0,
        });
    }

    // WoWSims publishes no game build in db.json.
    return "WoWSims " + createHash("sha256").update(json).digest("hex").slice(0, 12);
};

const getDbcData = async (logger: Logger, addItem: (item: ItemDataRow) => void) => {
    const { build, version } = await getCurrentDbcBuild("ItemSparse");
    const csvMapItemSparse = await loadDbc<{ ID: number; Display_lang: string; OverallQualityID: number }>(
        "ItemSparse",
        version,
        ["ID", "Display_lang", "OverallQualityID"]
    );
    const csvMapItem = await loadDbc<{ ID: number; IconFileDataID: number }>("Item", version, ["ID", "IconFileDataID"]);
    const iconNames = await getListfileIcons(logger, true);

    logger.log(`Have ${csvMapItemSparse.size} items from file.`);

    for (const newItemSparse of csvMapItemSparse.values()) {
        if (!newItemSparse.Display_lang) continue;

        const itemData = csvMapItem.get(newItemSparse.ID);
        if (!itemData) throw new Error("Item data for item missing! " + newItemSparse.ID);

        let itemIconName = itemData.IconFileDataID > 0 ? iconNames[itemData.IconFileDataID] : "";
        if (typeof itemIconName === "undefined") {
            itemIconName = "";
            logger.log(`Item icon ${itemData.IconFileDataID} not in listfile! ` + newItemSparse.ID);
        }

        addItem({
            itemId: newItemSparse.ID,
            itemName: newItemSparse.Display_lang,
            qualityId: newItemSparse.OverallQualityID,
            iconName: itemIconName,
            iconId: itemData.IconFileDataID,
        });
    }
    return build.toString();
};

export async function updateItemDb(): Promise<void> {
    const logger = new Logger("Item DB");

    const dbItemsRes = await getAllItems();
    if (dbItemsRes.isError) throw new Error("Getting items from DB failed.");
    const existingItems = new Map(dbItemsRes.rows.map((item) => [item.itemId, item]));

    logger.log(`Have ${dbItemsRes.rows.length} items from DB.`);

    const itemsToInsert: ItemDataRow[] = [];
    const itemsToUpdate: ItemDataRow[] = [];

    const addItem = (item: ItemDataRow) => {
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
    };

    const version =
        dbcBranch === "wowf" ? await getForeverData(logger, existingItems, addItem) : await getDbcData(logger, addItem);
    logger.log("Item database version: " + version);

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
        [version, Date.now().toString()]
    );
}
