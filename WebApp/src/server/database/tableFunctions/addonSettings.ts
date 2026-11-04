import type { PoolConnection } from "mysql2/promise";
import type { DbRowResult, DbRowsResult, DbUpdateResult } from "../database";
import { queryDbNoThrow, queryInsert, querySelect, querySelectSingle, queryUpdateOrInsert } from "../database";
import type { AddonItemOverrideRow, AddonRollCatRow, AddonRollWeightsRow, SettingsRow } from "../types";
import type { AddonCostWeight, AddonItemOverride, AddonRollCategory } from "@/shared/types";

const SET_DB_PFX = "addonsetting_";

export const getSimpleAddonSetting = (key: string): Promise<DbRowResult<SettingsRow>> => {
    return querySelectSingle<SettingsRow>("SELECT * FROM settings WHERE skey=?", [SET_DB_PFX + key]);
};

export const setSimpleAddonSetting = (key: string, val: string, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<SettingsRow>("settings", { skey: key }, { svalue: val }, conn);
};

export const getAddonRollCategories = (): Promise<DbRowsResult<AddonRollCatRow>> => {
    // order overrides after default entries so consumers automatically process default entries first.
    return querySelect<AddonRollCatRow>("SELECT * FROM addon_roll_cats ORDER BY is_class_override ASC;");
};

export const setAddonRollCategory = (cat: AddonRollCategory, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<AddonRollCatRow>(
        "addon_roll_cats",
        { name: cat.name },
        { color: cat.color, cost_fixed: cat.costBaseFixed, cost_percent: cat.costBasePercent },
        conn
    );
};

export const getAddonRollWeights = (): Promise<DbRowsResult<AddonRollWeightsRow>> => {
    return querySelect<AddonRollWeightsRow>("SELECT * FROM addon_roll_weights;");
};

export const setAddonRollWeight = async (weight: AddonCostWeight, conn?: PoolConnection): Promise<boolean> => {
    const defRes = await queryUpdateOrInsert<AddonRollWeightsRow>(
        "addon_slot_weights",
        { slot_id: weight.slot, is_class_override: 0 },
        { multiplier: weight.default },
        conn
    );

    if (defRes.isError) {
        return false;
    }

    const delRes = await queryDbNoThrow("DELETE FROM addon_slot_weights WHERE slot_id=? AND is_class_override!=?", [
        weight.slot,
        0,
    ]);

    if (delRes.isError) {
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
