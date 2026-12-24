import express from "express";
import type { Request, Response } from "express";
import { AccPermissions } from "@/shared/permissions";
import { getAuthFromRequest } from "../auth";
import { send500Db, checkAuth, sendApiResponse } from "../util";
import { Logger } from "@/server/Logger";
import { updateItemDb } from "@/server/database/dbcLoader/itemDataLoader";
import type { ApiItemDbStatusRes, ApiItemDbUpdateRes, ApiItemListRes } from "@/shared/types";
import { getAllItems } from "@/server/database/tableFunctions/itemData";
import { getSetting } from "@/server/database/tableFunctions/settings";

export const itemRouter = express.Router();

itemRouter.get("/all", async (req: Request, res: Response): Promise<void> => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.DATA_VIEW)) return;

    const rowsResult = await getAllItems();
    if (rowsResult.isError) return send500Db(res);

    const itemDbVer = await getSetting("itemDbUpdated");
    if (itemDbVer.isError) return send500Db(res);
    const idbVer = parseInt(itemDbVer.row?.svalue ?? "0") || 0;

    sendApiResponse<ApiItemListRes>(res, { list: rowsResult.rows, version: idbVer });
});

let updateState: ApiItemDbStatusRes["state"] = "idle";

itemRouter.get("/status", async (req: Request, res: Response): Promise<void> => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.SETTINGS_VIEW)) return;

    const state = updateState;
    const [version, updated] = await Promise.all([getSetting("itemDbVersion"), getSetting("itemDbUpdated")]);
    if (version.isError || updated.isError) return send500Db(res);

    sendApiResponse<ApiItemDbStatusRes>(res, {
        version: version.row?.svalue ?? null,
        updated: Number(updated.row?.svalue) || null,
        state,
    });
});

itemRouter.post("/update", async (req: Request, res: Response): Promise<void> => {
    const auth = await getAuthFromRequest(req);
    if (!checkAuth(res, auth, AccPermissions.ADMIN)) return;

    const alreadyRunning = updateState === "running";
    if (!alreadyRunning) {
        updateState = "running";
        updateItemDb().then(
            () => {
                updateState = "idle";
            },
            (error) => {
                updateState = "failed";
                new Logger("Item DB").logError("Item database update failed.", error);
            }
        );
    }
    sendApiResponse<ApiItemDbUpdateRes>(res, { alreadyRunning });
});
