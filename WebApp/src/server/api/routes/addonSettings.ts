import express from "express";
import type { Request, Response } from "express";
import { getAuthFromRequest } from "../auth";
import { checkAuth, send400, send500, send500Db, sendApiResponse } from "../util";
import { AccPermissions } from "@/shared/permissions";
import type { AddonSettings, ApiAddonSettingRes, ApiSetAddonSettingReq } from "@/shared/types";
import { addAuditEntry } from "@/server/database/tableFunctions/audit";
import { getConnection } from "@/server/database/database";
import { classData, InventoryType } from "@/shared/wow";
import {
    getAddonItemOverrides,
    getAddonRollCategories,
    getAddonRollWeights,
    getSimpleAddonSetting,
    setAddonItemOverride,
    setAddonRollCategory,
    setAddonRollWeight,
    setSimpleAddonSetting,
} from "@/server/database/tableFunctions/addonSettings";
import { Logger } from "@/server/Logger";

export const addonSettingsRouter = express.Router();

const KEY_START_POINTS = "startPoints";
const KEY_END_POINTS = "endPoints";
const logger = new Logger("Addon Settings API");

const getCurrentSettings = async (res: Response) => {
    const startPointRes = await getSimpleAddonSetting(KEY_START_POINTS);
    const endPointRes = await getSimpleAddonSetting(KEY_END_POINTS);
    if (startPointRes.isError || endPointRes.isError) return send500Db(res);

    const as: AddonSettings = {
        startPoints: startPointRes.row ? parseInt(startPointRes.row.svalue) : 0,
        endPoints: endPointRes.row ? parseInt(endPointRes.row.svalue) : 0,
        rollCats: [],
        slotWeights: [],
        itemOverrides: [],
    };

    const cats = await getAddonRollCategories();
    if (cats.isError) return send500Db(res);

    for (const cat of cats.rows) {
        as.rollCats.push({
            name: cat.name,
            ordernum: cat.ordernum,
            color: cat.color,
            costBaseFixed: cat.cost_fixed,
            costBasePercent: cat.cost_percent,
        });
    }

    const weights = await getAddonRollWeights();
    if (weights.isError) return send500Db(res);

    for (const weight of weights.rows) {
        if (!weight.is_class_override) {
            as.slotWeights.push({
                slot: weight.slot_id,
                default: weight.multiplier,
                classOverrides: [],
            });
            continue;
        }

        const entry = as.slotWeights.find((v) => v.slot == weight.slot_id);

        if (!entry) {
            logger.logError("Unexpected order of roll weight results from DB, class override before default entry.");
            return send500(res, "Fetching weights from DB failed.");
        }

        entry.classOverrides.push({ classId: weight.is_class_override, mult: weight.multiplier });
    }

    const itemOverrides = await getAddonItemOverrides();
    if (itemOverrides.isError) return send500Db(res);

    for (const ior of itemOverrides.rows) {
        as.itemOverrides.push({
            itemId: ior.item_id,
            disabledCats: ior.disable_cats ? ior.disable_cats.split(",") : [],
            weightMult: ior.multiplier,
        });
    }

    return as;
};

addonSettingsRouter.get("/", async (req: Request, res: Response): Promise<void> => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.ADDON_SETTINGS_VIEW)) return;

    const as = await getCurrentSettings(res);

    if (!as) {
        // Response sent in getCurrentSettings
        return;
    }

    sendApiResponse<ApiAddonSettingRes>(res, { settings: as });
});

const isValidInvType = (invType: number): invType is InventoryType => {
    switch (invType) {
        case InventoryType.NonEquip:
        case InventoryType.Head:
        case InventoryType.Neck:
        case InventoryType.Shoulder:
        case InventoryType.Body:
        case InventoryType.Chest:
        case InventoryType.Waist:
        case InventoryType.Legs:
        case InventoryType.Feet:
        case InventoryType.Wrist:
        case InventoryType.Hand:
        case InventoryType.Finger:
        case InventoryType.Trinket:
        case InventoryType.Weapon:
        case InventoryType.Shield:
        case InventoryType.Ranged:
        case InventoryType.Cloak:
        case InventoryType.Weapon2H:
        case InventoryType.Bag:
        case InventoryType.Tabard:
        case InventoryType.Robe:
        case InventoryType.Weaponmainhand:
        case InventoryType.Weaponoffhand:
        case InventoryType.Holdable:
        case InventoryType.Ammo:
        case InventoryType.Thrown:
        case InventoryType.Rangedright:
        case InventoryType.Quiver:
        case InventoryType.Relic:
        case InventoryType.ProfessionTool:
        case InventoryType.ProfessionGear:
        case InventoryType.EquipablespellOffensive:
        case InventoryType.EquipablespellUtility:
        case InventoryType.EquipablespellDefensive:
        case InventoryType.EquipablespellWeapon:
            return true;
        default:
            return false;
    }
};

const validateAddonSettings = (res: Response, setReq: Partial<ApiSetAddonSettingReq>): boolean => {
    const invalid = (path: string): false => {
        send400(res, `Invalid addon setting: ${path}.`);
        return false;
    };
    const isObject = (value: unknown): value is Record<string, unknown> =>
        typeof value === "object" && value !== null && !Array.isArray(value);
    const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

    if (!isObject(setReq)) return invalid("request body must be an object");

    for (const key of ["startPoints", "endPoints"] as const) {
        if (setReq[key] !== undefined && !isNumber(setReq[key])) return invalid(key);
    }

    if (setReq.rollCats !== undefined) {
        if (!Array.isArray(setReq.rollCats)) return invalid("rollCats");
        for (const [index, category] of setReq.rollCats.entries()) {
            if (
                !isObject(category) ||
                typeof category.name !== "string" ||
                typeof category.color !== "string" ||
                !isNumber(category.ordernum) ||
                !Number.isInteger(category.ordernum) ||
                category.ordernum < 0 ||
                category.ordernum > 0xffffffff ||
                !isNumber(category.costBaseFixed) ||
                !isNumber(category.costBasePercent)
            ) {
                return invalid(`rollCats[${index}]`);
            }
        }
    }

    if (setReq.slotWeights !== undefined) {
        if (!Array.isArray(setReq.slotWeights)) return invalid("slotWeights");
        for (const [key, weight] of setReq.slotWeights.entries()) {
            if (
                !isObject(weight) ||
                !isNumber(weight.slot) ||
                !isValidInvType(weight.slot) ||
                !isNumber(weight.default) ||
                !Array.isArray(weight.classOverrides)
            ) {
                return invalid(`slotWeights[${key}]`);
            }
            for (const override of weight.classOverrides) {
                if (
                    !isObject(override) ||
                    !isNumber(override.classId) ||
                    !Object.prototype.hasOwnProperty.call(classData, override.classId) ||
                    !isNumber(override.mult)
                ) {
                    return invalid(`slotWeights[${key}].classOverrides`);
                }
            }
        }
    }

    if (setReq.itemOverrides !== undefined) {
        if (!Array.isArray(setReq.itemOverrides)) return invalid("itemOverrides");
        for (const [key, item] of setReq.itemOverrides.entries()) {
            if (
                !isObject(item) ||
                !isNumber(item.itemId) ||
                !isNumber(item.weightMult) ||
                !Array.isArray(item.disabledCats) ||
                !item.disabledCats.every((category: unknown) => typeof category === "string")
            ) {
                return invalid(`itemOverrides[${key}]`);
            }
        }
    }

    return true;
};

addonSettingsRouter.post("/", async (req: Request, res: Response): Promise<void> => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.ADDON_SETTINGS_EDIT)) {
        return;
    }

    const data = req.body as Partial<ApiSetAddonSettingReq>;

    if (!validateAddonSettings(res, data)) {
        return;
    }

    const conn = await getConnection();

    try {
        await conn.beginTransaction();

        if (typeof data.startPoints === "number") {
            const uptRes = await setSimpleAddonSetting(KEY_START_POINTS, data.startPoints.toString(), conn);
            if (uptRes.isError) throw new Error();
        }

        if (typeof data.endPoints === "number") {
            const uptRes = await setSimpleAddonSetting(KEY_END_POINTS, data.endPoints.toString(), conn);
            if (uptRes.isError) throw new Error();
        }

        if (data.rollCats) {
            for (const cat of data.rollCats) {
                const ures = await setAddonRollCategory(cat, conn);
                if (ures.isError) throw new Error();
            }
        }

        if (data.slotWeights) {
            for (const weight of data.slotWeights) {
                const success = await setAddonRollWeight(weight, conn);
                if (!success) throw new Error();
            }
        }

        if (data.itemOverrides) {
            for (const ior of data.itemOverrides) {
                const iorRes = await setAddonItemOverride(ior, conn);
                if (iorRes.isError) throw new Error();
            }
        }

        await conn.commit();
    } catch (error) {
        logger.logError("Error while updating addon settings.", error);
        await conn.rollback();
        return send500Db(res);
    } finally {
        conn.release();
    }

    await addAuditEntry(auth.user.loginId, auth.user.userName, "Updated addon settings", "");

    sendApiResponse(res, true);
});
