import express from "express";
import { AccPermissions } from "@/shared/permissions";
import { subscribePlanner } from "../../plannerEvents";
import { getAuthFromRequest } from "../../auth";
import { checkAuth, send500Db } from "../../util";
import { readPlannerSnapshot } from "./transaction";
import { registerRoster } from "./roster";
import { registerAttendance } from "./attendance";
import { registerSetups } from "./setups";
import { registerSettings } from "./settings";

export const plannerRouter = express.Router();
plannerRouter.get("/", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (checkAuth(res, auth, AccPermissions.PLANNER_VIEW)) await readPlannerSnapshot(res);
});
plannerRouter.get("/events", async (req, res) => {
    const auth = await getAuthFromRequest(req);
    if (auth?.isDbError) return send500Db(res);
    if (!auth?.validLogin || !auth.hasPermission(AccPermissions.PLANNER_VIEW)) {
        res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
        res.end("event: revoked\ndata: {}\n\n");
        return;
    }
    await subscribePlanner(req, res);
});
registerRoster(plannerRouter);
registerAttendance(plannerRouter);
registerSetups(plannerRouter);
registerSettings(plannerRouter);
