import express from "express";
import type { Request, Response } from "express";
import type { ApiProfessionListRes, ApiProfessionRes, ApiProfessionUpdateRes } from "@/shared/types";
import { Logger } from "@/server/Logger";
import { getAuthFromRequest } from "../auth";
import { checkAuth, send400, send404, send500Db, sendApiResponse } from "../util";
import { parseProfessionExport, parseProfessionUint } from "@/server/importExport/parseProfessionData";
import { getProfessionDetails, getProfessionList, updateUserProfession } from "@/server/database/tableFunctions/professions";
import { addAuditEntry } from "@/server/database/tableFunctions/audit";

export const professionsRouter = express.Router();
const logger = new Logger("Professions API");

professionsRouter.post("/update", async (req: Request, res: Response): Promise<void> => {
    try {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth)) return;

        const parsed = await parseProfessionExport(req.body?.input);
        if (!parsed.data) return send400(res, parsed.error ?? "Invalid profession export.");
        const data = parsed.data;
        const result = await updateUserProfession(auth.user.loginId, data);
        if (result.validationError) return send400(res, result.validationError);
        if (result.isError || result.professionId === undefined) return send500Db(res);
        await addAuditEntry(
            auth.user.loginId,
            auth.user.userName,
            "Updated profession",
            `Character: ${data.characterName}, Skill line: ${data.skillLineId}, Level: ${data.skillLevel}, Recipes: ${data.recipeSpellIds.length}`
        );
        sendApiResponse<ApiProfessionUpdateRes>(res, {
            professionId: result.professionId,
            characterName: data.characterName,
            skillLineId: data.skillLineId,
            skillLevel: data.skillLevel,
            recipeCount: data.recipeSpellIds.length,
        });
    } catch (error) {
        logger.logError("Could not update profession data.", error);
        send500Db(res);
    }
});

professionsRouter.get("/list", async (req: Request, res: Response): Promise<void> => {
    try {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth)) return;
        const result = await getProfessionList();
        if (result.isError) return send500Db(res);
        sendApiResponse<ApiProfessionListRes>(res, { list: result.rows });
    } catch (error) {
        logger.logError("Could not list professions.", error);
        send500Db(res);
    }
});

professionsRouter.get(["/profession", "/profession/:skillLineId"], async (req: Request, res: Response): Promise<void> => {
    try {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth)) return;
        const skillLineId = parseProfessionUint(req.params.skillLineId ?? req.query.skillLineId);
        if (skillLineId === undefined) return send400(res, "Invalid or missing skillLineId.");
        const result = await getProfessionDetails(skillLineId);
        if (result.isError) return send500Db(res);
        if (!result.row) return send404(res, "Profession not found.");
        sendApiResponse<ApiProfessionRes>(res, { profession: result.row });
    } catch (error) {
        logger.logError("Could not get profession data.", error);
        send500Db(res);
    }
});
