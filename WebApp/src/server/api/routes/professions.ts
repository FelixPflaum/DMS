import express from "express";
import type { Request, Response } from "express";
import type { ApiProfessionDeleteReq, ApiProfessionListRes, ApiProfessionRes, ApiProfessionUpdateRes } from "@/shared/types";
import { Logger } from "@/server/Logger";
import { getAuthFromRequest } from "../auth";
import { checkAuth, checkAuthNoResponse, send400, send404, send500Db, sendApiResponse } from "../util";
import { parseProfessionExport, parseProfessionUint } from "@/server/importExport/parseProfessionData";
import {
    deleteUserProfession,
    getProfessionDetails,
    getProfessionList,
    updateUserProfession,
} from "@/server/database/tableFunctions/professions";
import { addAuditEntry } from "@/server/database/tableFunctions/audit";

export const professionsRouter = express.Router();
const logger = new Logger("Professions API");

professionsRouter.post("/delete", async (req: Request, res: Response): Promise<void> => {
    try {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth)) return;

        const data = req.body as Partial<ApiProfessionDeleteReq> | undefined;
        const characterName = data?.characterName;
        const skillLineId = data?.skillLineId;
        if (
            typeof characterName !== "string" ||
            !characterName ||
            characterName.trim() !== characterName ||
            characterName.length > 30 ||
            /[:\u0000-\u001f\u007f,]/.test(characterName)
        ) {
            return send400(res, "Invalid character name; expected 1 to 30 characters.");
        }
        if (
            typeof skillLineId !== "number" ||
            !Number.isInteger(skillLineId) ||
            skillLineId <= 0 ||
            skillLineId > 0xffffffff
        ) {
            return send400(res, "Invalid skillLineId; expected a positive unsigned integer.");
        }

        const result = await deleteUserProfession(auth.user.loginId, characterName, skillLineId);
        if (result.isError) return send500Db(res);
        if (!result.affectedRows) return send404(res, "Profession entry not found.");
        await addAuditEntry(
            auth.user.loginId,
            auth.user.userName,
            "Deleted profession",
            `Character: ${characterName}, Skill line: ${skillLineId}`
        );
        sendApiResponse(res, true);
    } catch (error) {
        logger.logError("Could not delete profession data.", error);
        send500Db(res);
    }
});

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
        const authIsValid = checkAuthNoResponse(auth);

        const result = await getProfessionList();
        if (result.isError) return send500Db(res);

        // Don't expose discord IDs for public requests.
        if (!authIsValid) {
            for (const row of result.rows) {
                for (const char of row.characters) {
                    char.userId = "";
                }
            }
        }

        sendApiResponse<ApiProfessionListRes>(res, { list: result.rows });
    } catch (error) {
        logger.logError("Could not list professions.", error);
        send500Db(res);
    }
});

professionsRouter.get(["/profession", "/profession/:skillLineId"], async (req: Request, res: Response): Promise<void> => {
    try {
        const auth = await getAuthFromRequest(req);
        const authIsValid = checkAuthNoResponse(auth);

        const skillLineId = parseProfessionUint(req.params.skillLineId ?? req.query.skillLineId);
        if (skillLineId === undefined) return send400(res, "Invalid or missing skillLineId.");
        const result = await getProfessionDetails(skillLineId);
        if (result.isError) return send500Db(res);
        if (!result.row) return send404(res, "Profession not found.");

        if (!authIsValid) {
            for (const char of result.row.characters) {
                char.userId = "";
            }
            for (const rec of result.row.recipes) {
                for (const char of rec.characters) {
                    char.userId = "";
                }
            }
        }

        sendApiResponse<ApiProfessionRes>(res, { profession: result.row });
    } catch (error) {
        logger.logError("Could not get profession data.", error);
        send500Db(res);
    }
});
