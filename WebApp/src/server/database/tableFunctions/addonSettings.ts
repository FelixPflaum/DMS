import type { PoolConnection } from "mysql2/promise";
import type { DbDeleteResult, DbRowResult, DbRowsResult, DbUpdateResult } from "../database";
import { queryInsert, querySelect, querySelectSingle, queryUpdateOrInsert, queryDelete, queryDbNoThrow } from "../database";
import type { AddonItemOverrideRow, AddonRollCatRow, AddonRollWeightsRow, SettingsRow } from "../types";
import type { AddonCostWeight, AddonItemOverride, AddonRollCategory, AddonRollType, AddonSettings } from "@/shared/types";
import { Logger } from "@/server/Logger";

const logger = new Logger("Addon Settings DB");

const SET_DB_PFX = "as_";

export const getSimpleAddonSetting = (key: string, conn?: PoolConnection): Promise<DbRowResult<SettingsRow>> => {
    return querySelectSingle<SettingsRow>("SELECT * FROM settings WHERE skey=?", [SET_DB_PFX + key], conn);
};

export const setSimpleAddonSetting = (key: string, val: string, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<SettingsRow>("settings", { skey: SET_DB_PFX + key }, { svalue: val }, conn);
};

export const getAddonRollCategories = (conn?: PoolConnection): Promise<DbRowsResult<AddonRollCatRow>> => {
    return querySelect<AddonRollCatRow>("SELECT * FROM addon_roll_cats;", undefined, conn);
};

export const setAddonRollCategory = (cat: AddonRollCategory, conn?: PoolConnection): Promise<DbUpdateResult> => {
    return queryUpdateOrInsert<AddonRollCatRow>(
        "addon_roll_cats",
        { name: cat.name },
        {
            color: cat.color,
            cost_fixed: cat.costBaseFixed,
            cost_percent: cat.costBasePercent,
            ordernum: cat.ordernum,
            min_points_needed: cat.minPointsNeeded,
            need_roll: cat.isNeedRoll ? 1 : 0,
            roll_type: cat.rollType,
            nocomp_cost_fixed: cat.noCompCostBaseFixed,
            nocomp_cost_percent: cat.noCompCostBasePercent,
        },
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

export const getAddonRollWeights = (conn?: PoolConnection): Promise<DbRowsResult<AddonRollWeightsRow>> => {
    // Defaults must precede class overrides when assembling the API response.
    return querySelect<AddonRollWeightsRow>(
        "SELECT * FROM addon_slot_weights ORDER BY is_class_override ASC;",
        undefined,
        conn
    );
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

export const getAddonItemOverrides = (conn?: PoolConnection): Promise<DbRowsResult<AddonItemOverrideRow>> => {
    return querySelect<AddonItemOverrideRow>("SELECT * FROM addon_item_overrides;", undefined, conn);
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

export const KEY_START_POINTS = "startPoints";
export const KEY_END_POINTS = "endPoints";

export const getAddonSettingObj = async (
    conn?: PoolConnection
): Promise<{ settings?: AddonSettings; isError?: boolean }> => {
    const startPointRes = await getSimpleAddonSetting(KEY_START_POINTS, conn);
    const endPointRes = await getSimpleAddonSetting(KEY_END_POINTS, conn);
    if (startPointRes.isError || endPointRes.isError) return { isError: true };

    const addonSettings: AddonSettings = {
        startPoints: startPointRes.row ? parseInt(startPointRes.row.svalue) : 0,
        endPoints: endPointRes.row ? parseInt(endPointRes.row.svalue) : 0,
        rollCats: [],
        slotWeights: [],
        itemOverrides: [],
    };

    const cats = await getAddonRollCategories(conn);
    if (cats.isError) return { isError: true };

    for (const cat of cats.rows) {
        addonSettings.rollCats.push({
            name: cat.name,
            ordernum: cat.ordernum,
            color: cat.color,
            costBaseFixed: cat.cost_fixed,
            costBasePercent: cat.cost_percent,
            minPointsNeeded: cat.min_points_needed,
            isNeedRoll: cat.need_roll !== 0,
            rollType: cat.roll_type as AddonRollType,
            noCompCostBaseFixed: cat.nocomp_cost_fixed,
            noCompCostBasePercent: cat.nocomp_cost_percent,
        });
    }

    const weights = await getAddonRollWeights(conn);
    if (weights.isError) return { isError: true };

    for (const weight of weights.rows) {
        if (!weight.is_class_override) {
            addonSettings.slotWeights.push({
                slot: weight.slot_id,
                default: weight.multiplier,
                classOverrides: [],
            });
            continue;
        }

        const entry = addonSettings.slotWeights.find((v) => v.slot == weight.slot_id);

        if (!entry) {
            logger.logError("Unexpected order of roll weight results from DB, class override before default entry.");
            return { isError: true };
        }

        entry.classOverrides.push({ classId: weight.is_class_override, mult: weight.multiplier });
    }

    const itemOverrides = await getAddonItemOverrides(conn);
    if (itemOverrides.isError) return { isError: true };

    for (const ior of itemOverrides.rows) {
        addonSettings.itemOverrides.push({
            itemId: ior.item_id,
            disabledCats: ior.disable_cats ? ior.disable_cats.split(",") : [],
            weightMult: ior.multiplier,
        });
    }

    return { settings: addonSettings };
};

export const setAddonSettingsObj = async (settings: AddonSettings, conn: PoolConnection): Promise<boolean> => {
    try {
        const uptResSP = await setSimpleAddonSetting(KEY_START_POINTS, settings.startPoints.toString(), conn);
        if (uptResSP.isError) throw new Error();

        const uptResEP = await setSimpleAddonSetting(KEY_END_POINTS, settings.endPoints.toString(), conn);
        if (uptResEP.isError) throw new Error();

        const rollDelSuccess = await deleteAddonRollCategories(conn);
        if (!rollDelSuccess) throw new Error();

        for (const cat of settings.rollCats) {
            const ures = await setAddonRollCategory(cat, conn);
            if (ures.isError) throw new Error();
        }

        const weightDelSuccess = await deleteAddonRollWeights(conn);
        if (!weightDelSuccess) throw new Error();

        for (const weight of settings.slotWeights) {
            const success = await setAddonRollWeight(weight, conn);
            if (!success) throw new Error();
        }

        const ItemOverrideDelSuccess = await deleteAddonItemOverrides(conn);
        if (!ItemOverrideDelSuccess) throw new Error();

        for (const ior of settings.itemOverrides) {
            const iorRes = await setAddonItemOverride(ior, conn);
            if (iorRes.isError) throw new Error();
        }

        await conn.commit();
    } catch (error) {
        logger.logError("Error while updating addon settings.", error);
        return false;
    }
    return true;
};
