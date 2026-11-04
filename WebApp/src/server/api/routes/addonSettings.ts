import express from "express";
import type { Request, Response } from "express";
import { getAuthFromRequest } from "../auth";
import { checkAuth, send400, send500, send500Db, sendApiResponse } from "../util";
import { AccPermissions } from "@/shared/permissions";
import type { AddonSettings, ApiAddonSettingRes, ApiSetAddonSettingReq } from "@/shared/types";
import { addAuditEntry } from "@/server/database/tableFunctions/audit";
import { getConnection } from "@/server/database/database";
import { classData, InventorySlot } from "@/shared/wow";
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
            disabledCats: ior.disable_cats.split(","),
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

const isValidInvSlot = (slot: number): slot is InventorySlot => {
    switch (slot) {
        case InventorySlot.AMMO:
        case InventorySlot.HEAD:
        case InventorySlot.NECK:
        case InventorySlot.SHOULDER:
        case InventorySlot.BODY:
        case InventorySlot.CHEST:
        case InventorySlot.WAIST:
        case InventorySlot.LEGS:
        case InventorySlot.FEET:
        case InventorySlot.WRIST:
        case InventorySlot.HAND:
        case InventorySlot.FINGER1:
        case InventorySlot.FINGER2:
        case InventorySlot.TRINKET1:
        case InventorySlot.TRINKET2:
        case InventorySlot.BACK:
        case InventorySlot.MAINHAND:
        case InventorySlot.OFFHAND:
        case InventorySlot.RANGED:
        case InventorySlot.TABARD:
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
    const isNumericKey = (key: string): boolean => key.trim() !== "" && Number.isFinite(Number(key));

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
                !isNumber(category.costBaseFixed) ||
                !isNumber(category.costBasePercent)
            ) {
                return invalid(`rollCats[${index}]`);
            }
        }
    }

    if (setReq.slotWeights !== undefined) {
        if (!isObject(setReq.slotWeights)) return invalid("slotWeights");
        for (const [key, weight] of Object.entries(setReq.slotWeights)) {
            if (!isNumericKey(key)) return invalid(`slotWeights[${key}] key`);
            // Partial<Record<...>> allows an entry to be undefined.
            if (weight === undefined) continue;
            if (
                !isObject(weight) ||
                !isNumber(weight.slot) ||
                !isValidInvSlot(weight.slot) ||
                !isNumber(weight.default) ||
                !isObject(weight.classOverrides)
            ) {
                return invalid(`slotWeights[${key}]`);
            }
            for (const [classId, multiplier] of Object.entries(weight.classOverrides)) {
                if (
                    !Object.prototype.hasOwnProperty.call(classData, classId) ||
                    (multiplier !== undefined && !isNumber(multiplier))
                ) {
                    return invalid(`slotWeights[${key}].classOverrides[${classId}]`);
                }
            }
        }
    }

    if (setReq.itemOverrides !== undefined) {
        if (!isObject(setReq.itemOverrides)) return invalid("itemOverrides");
        for (const [key, item] of Object.entries(setReq.itemOverrides)) {
            if (
                !isNumericKey(key) ||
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
        conn.beginTransaction();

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

        conn.commit();
    } catch (error) {
        logger.logError("Error while updating addon settings.", error);
        send500Db(res);
        conn.rollback();
    } finally {
        conn.release();
    }

    await addAuditEntry(auth.user.loginId, auth.user.userName, "Updated addon settings", "");

    sendApiResponse(res, true);
});
