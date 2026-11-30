import express from "express";
import type { Request, Response } from "express";
import { getAuthFromRequest } from "../auth";
import { checkAuth, send400, send500Db, sendApiResponse } from "../util";
import { AccPermissions } from "@/shared/permissions";
import type { AddonRollType, AddonSettings, ApiAddonSettingRes, ApiSetAddonSettingReq } from "@/shared/types";
import { addAuditEntry } from "@/server/database/tableFunctions/audit";
import { getConnection } from "@/server/database/database";
import { classData, InventoryType } from "@/shared/wow";
import { getAddonSettingObj, setAddonSettingsObj } from "@/server/database/tableFunctions/addonSettings";

export const addonSettingsRouter = express.Router();

addonSettingsRouter.get("/", async (req: Request, res: Response): Promise<void> => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.ADDON_SETTINGS_VIEW)) return;

    const asRes = await getAddonSettingObj();

    if (asRes.isError || !asRes.settings) {
        send500Db(res);
        return;
    }

    sendApiResponse<ApiAddonSettingRes>(res, { settings: asRes.settings });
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

const isValidRollType = (t: string): t is AddonRollType => {
    switch (t) {
        case "roll":
        case "points":
        case "rollAndPoints":
            return true;
        default:
            return false;
    }
};

const validateAddonSettings = (res: Response, settings: Partial<AddonSettings>): boolean => {
    const invalid = (path: string): false => {
        send400(res, `Invalid addon setting: ${path}.`);
        return false;
    };
    const isObject = (value: unknown): value is Record<string, unknown> =>
        typeof value === "object" && value !== null && !Array.isArray(value);
    const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

    if (!isObject(settings)) return invalid("request body must be an object");

    for (const key of ["startPoints", "endPoints"] as const) {
        if (settings[key] === undefined || !isNumber(settings[key])) return invalid(key);
    }

    if (settings.rollCats === undefined) {
        return invalid("rollCats");
    }

    if (!Array.isArray(settings.rollCats)) return invalid("rollCats");
    for (const [index, category] of settings.rollCats.entries()) {
        if (
            !isObject(category) ||
            typeof category.name !== "string" ||
            typeof category.color !== "string" ||
            !isNumber(category.ordernum) ||
            !Number.isInteger(category.ordernum) ||
            category.ordernum < 0 ||
            category.ordernum > 0xffffffff ||
            !isNumber(category.costBaseFixed) ||
            !isNumber(category.costBasePercent) ||
            !isNumber(category.minPointsNeeded) ||
            category.minPointsNeeded < 0 ||
            typeof category.isNeedRoll !== "boolean" ||
            !isValidRollType(category.rollType) ||
            !isNumber(category.noCompCostBaseFixed) ||
            !isNumber(category.noCompCostBasePercent)
        ) {
            return invalid(`rollCats[${index}]`);
        }
    }

    if (settings.slotWeights === undefined) {
        return invalid("slotWeights");
    }

    if (!Array.isArray(settings.slotWeights)) return invalid("slotWeights");
    for (const [key, weight] of settings.slotWeights.entries()) {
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

    if (settings.itemOverrides === undefined) {
        return invalid("itemOverrides");
    }

    if (!Array.isArray(settings.itemOverrides)) return invalid("itemOverrides");
    for (const [key, item] of settings.itemOverrides.entries()) {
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

    return true;
};

addonSettingsRouter.post("/", async (req: Request, res: Response): Promise<void> => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.ADDON_SETTINGS_EDIT)) {
        return;
    }

    const data = req.body as Partial<ApiSetAddonSettingReq>;
    const settings = data.settings;

    if (!settings) {
        return send400(res, "Missing settings property!");
    }

    if (!validateAddonSettings(res, settings)) {
        return;
    }

    const conn = await getConnection();

    await conn.beginTransaction();
    const success = await setAddonSettingsObj(settings, conn);
    if (success) {
        await conn.commit();
        conn.release();
    } else {
        await conn.rollback();
        send500Db(res);
        conn.release();
        return;
    }

    await addAuditEntry(auth.user.loginId, auth.user.userName, "Updated addon settings", "");

    sendApiResponse(res, true);
});
