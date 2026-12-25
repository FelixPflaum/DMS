import type { PoolConnection } from "mysql2/promise";
import type { DbRowResult, DbUpdateResult } from "../database";
import { querySelectSingle, queryUpdateOrInsert } from "../database";
import type { SettingsRow } from "../types";

/**
 * Get settings entry from DB.
 * @param key
 * @returns
 */
export const getSetting = (key: string, conn?: PoolConnection): Promise<DbRowResult<SettingsRow>> => {
    return querySelectSingle<SettingsRow>("SELECT * FROM settings WHERE skey=?", [key], conn);
};

/**
 * Set settings entry in DB.
 * @param key
 * @returns
 */
export const setSetting = (key: string, value: string, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<SettingsRow>("settings", { skey: key }, { svalue: value }, conn);
};
