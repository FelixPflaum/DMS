import type { PoolConnection } from "mysql2/promise";
import type { DbDeleteResult, DbRowResult, DbRowsResult, DbUpdateResult } from "../database";
import { queryInsert, querySelect, querySelectSingle, queryUpdateOrInsert, queryDelete, queryDbNoThrow } from "../database";
import type { AddonItemOverrideRow, AddonRollCatRow, AddonRollWeightsRow, SettingsRow } from "../types";
import type { AddonCostWeight, AddonItemOverride, AddonRollCategory } from "@/shared/types";

const SET_DB_PFX = "as_";

export const getSimpleAddonSetting = (key: string): Promise<DbRowResult<SettingsRow>> => {
    return querySelectSingle<SettingsRow>("SELECT * FROM settings WHERE skey=?", [SET_DB_PFX + key]);
};

export const setSimpleAddonSetting = (key: string, val: string, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<SettingsRow>("settings", { skey: SET_DB_PFX + key }, { svalue: val }, conn);
};

export const getAddonRollCategories = (): Promise<DbRowsResult<AddonRollCatRow>> => {
    return querySelect<AddonRollCatRow>("SELECT * FROM addon_roll_cats;");
};

export const setAddonRollCategory = (cat: AddonRollCategory, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<AddonRollCatRow>(
        "addon_roll_cats",
        { name: cat.name },
        { color: cat.color, cost_fixed: cat.costBaseFixed, cost_percent: cat.costBasePercent, ordernum: cat.ordernum },
        conn
    );
};

export const deleteAddonRollCategory = (catName: string, conn?: PoolConnection): Promise<DbDeleteResult> => {
    return queryDelete("addon_roll_cats", { name: catName }, conn);
};

export const deleteAddonRollCategories = async (conn?: PoolConnection): Promise<boolean> => {
    const res = await queryDbNoThrow("DELETE FROM addon_roll_cats;", undefined, conn);
    return !res.isError;
};

export const getAddonRollWeights = (): Promise<DbRowsResult<AddonRollWeightsRow>> => {
    // Defaults must precede class overrides when assembling the API response.
    return querySelect<AddonRollWeightsRow>("SELECT * FROM addon_slot_weights ORDER BY is_class_override ASC;");
};

export const setAddonRollWeight = async (weight: AddonCostWeight, conn: PoolConnection): Promise<boolean> => {
    const defRes = await queryUpdateOrInsert<AddonRollWeightsRow>(
        "addon_slot_weights",
        { slot_id: weight.slot, is_class_override: 0 },
        { multiplier: weight.default },
        conn
    );

    if (defRes.isError) {
        return false;
    }

    try {
        await conn.query("DELETE FROM addon_slot_weights WHERE slot_id=? AND is_class_override!=?", [weight.slot, 0]);
    } catch {
        return false;
    }

    for (const override of weight.classOverrides) {
        const ires = await queryInsert<AddonRollWeightsRow>(
            "addon_slot_weights",
            { slot_id: weight.slot, is_class_override: override.classId, multiplier: override.mult },
            conn
        );
        if (ires === 0) {
            return false;
        }
    }

    return true;
};

export const deleteAddonRollWeight = (slotId: number, conn?: PoolConnection): Promise<DbDeleteResult> => {
    return queryDelete("addon_slot_weights", { slot_id: slotId }, conn);
};

export const deleteAddonRollWeights = async (conn?: PoolConnection): Promise<boolean> => {
    const res = await queryDbNoThrow("DELETE FROM addon_slot_weights;", undefined, conn);
    return !res.isError;
};

export const getAddonItemOverrides = (): Promise<DbRowsResult<AddonItemOverrideRow>> => {
    return querySelect<AddonItemOverrideRow>("SELECT * FROM addon_item_overrides;");
};

export const setAddonItemOverride = (override: AddonItemOverride, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<AddonItemOverrideRow>(
        "addon_item_overrides",
        { item_id: override.itemId },
        { multiplier: override.weightMult, disable_cats: override.disabledCats.join(",") },
        conn
    );
};

export const deleteAddonItemOverride = (itemId: number, conn?: PoolConnection): Promise<DbDeleteResult> => {
    return queryDelete("addon_item_overrides", { item_id: itemId }, conn);
};

export const deleteAddonItemOverrides = async (conn?: PoolConnection): Promise<boolean> => {
    const res = await queryDbNoThrow("DELETE FROM addon_item_overrides;", undefined, conn);
    return !res.isError;
};
