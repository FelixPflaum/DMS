import type { ApiItemEntry, ApiItemListRes } from "@/shared/types";
import { apiGet } from "../serverApi";
import { config } from "../config";

const itemUrl = "/api/items/all";
let items: Record<number, ApiItemEntry> = {};
let loadedVersion: number | undefined;
let requiredVersion = 0;
let isLoadingPromise: Promise<boolean> | undefined;

try {
    window.localStorage.removeItem("itemData");
} catch {
    // The browser may block access to the legacy cache.
}

/**
 * Check if item data is loaded.
 * @param version If set only return true if data was loaded and its version is same or higher.
 * @returns
 */
export const isItemDataLoaded = (version?: number): boolean => {
    return loadedVersion !== undefined && loadedVersion >= (version ?? requiredVersion);
};

/**
 * Load the catalog from the browser cache or refresh it from the API.
 * @returns true if data was loaded successfully, false otherwise.
 */
export const loadItemData = async (version = 0): Promise<boolean> => {
    requiredVersion = Math.max(requiredVersion, version);
    if (isLoadingPromise) return isLoadingPromise;

    isLoadingPromise = fetchItemData().finally(() => {
        isLoadingPromise = undefined;
    });
    return isLoadingPromise;
};

function setItemData(data: ApiItemListRes): void {
    const catalog: Record<number, ApiItemEntry> = {};
    for (const item of data.list) catalog[item.itemId] = item;
    items = catalog;
    loadedVersion = data.version;
}

async function fetchItemData(): Promise<boolean> {
    let cache: Cache | undefined;
    try {
        cache = await window.caches?.open("item-catalog");
        const response = await cache?.match(itemUrl);
        const cached: ApiItemListRes | undefined = await response?.json();
        if (cached && Number.isFinite(cached.version) && cached.version >= requiredVersion) {
            setItemData(cached);
            return true;
        }
    } catch {
        // A blocked or unreadable cache is a cache miss.
    }

    let itemData: ApiItemListRes;
    try {
        itemData = await apiGet<ApiItemListRes>(itemUrl);
        if (itemData.error) throw new Error(itemData.error);
        setItemData(itemData);
    } catch (error) {
        alert("Failed to load item data: " + (error instanceof Error ? error.message : String(error)));
        return false;
    }

    try {
        const jsonResponse = Response.json(itemData);
        const size = JSON.stringify(itemData).length;
        await cache?.put(itemUrl, jsonResponse);
        console.log(`Cached data for ${itemData.list.length} items (${Math.round((size / 1024) * 100) / 100} kB).`);
    } catch (error) {
        // Keep the in-memory catalog usable even when storage is full.
        console.error(error);
    }
    return true;
}

/**
 * Get data for an item.
 * @param itemId
 * @returns
 */
export const getItemData = (itemId: number): ApiItemEntry | undefined => {
    return items[itemId];
};

/**
 * Get URL to item page.
 * @param itemId
 * @returns
 */
export const getItemInfoUrl = (itemId: number): string => {
    return `https://www.wowhead.com/${config.wowheadBranch}/item=${itemId}`;
};

/**
 * Get URL to item icon.
 * @param iconName
 * @returns
 */
export const getItemIconUrl = (iconName: string): string => {
    // TODO: Fix this in DB?
    iconName = iconName.toLowerCase();
    return `https://wow.zamimg.com/images/wow/icons/small/${iconName}.jpg`;
};
