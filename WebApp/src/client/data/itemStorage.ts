import type { ApiItemEntry, ApiItemListRes } from "@/shared/types";
import { apiGet } from "../serverApi";
import { config } from "../config";

// TODO: make this not suck this much

type ItemStorage = {
    version: number;
    items: Record<number, ApiItemEntry>;
};

const itemStorage: ItemStorage = {
    items: {},
    version: 0,
};

let wasLoaded = false;
let isLoadingPromise: Promise<boolean> | undefined;

function loadFromLocalStorage(): boolean {
    const data = window.localStorage.getItem("itemData");
    if (data) {
        const ld = JSON.parse(data) as ItemStorage;
        itemStorage.items = ld.items;
        itemStorage.version = ld.version;
        wasLoaded = true;
        return true;
    }
    return false;
}
loadFromLocalStorage();

/**
 * Check if item data is loaded.
 * @param version If set only return true if data was loaded and its version is same or higher.
 * @returns
 */
export const isItemDataLoaded = (version?: number): boolean => {
    return wasLoaded && (!version || version <= itemStorage.version);
};

/**
 * Load item data from API.
 * @returns true if data was loaded successfully, false otherwise.
 */
export const loadItemData = async (): Promise<boolean> => {
    if (isLoadingPromise) return isLoadingPromise;

    isLoadingPromise = fetchItemData().finally(() => {
        isLoadingPromise = undefined;
    });
    return isLoadingPromise;
};

async function fetchItemData(): Promise<boolean> {
    try {
        const itemData = await apiGet<ApiItemListRes>("/api/items/all");
        if (itemData.error) throw new Error(itemData.error);

        for (const item of itemData.list) {
            itemStorage.items[item.itemId] = item;
        }
        itemStorage.version = itemData.version;
        wasLoaded = true;
    } catch (error) {
        alert("Failed to load item data: " + (error instanceof Error ? error.message : String(error)));
        return false;
    }

    try {
        window.localStorage.setItem("itemData", JSON.stringify(itemStorage));
    } catch (error) {
        console.warn("Could not cache item data in local storage.", error);
    }
    return true;
}

/**
 * Get data for an item.
 * @param itemId
 * @returns
 */
export const getItemData = (itemId: number): ApiItemEntry | undefined => {
    return itemStorage.items[itemId];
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
