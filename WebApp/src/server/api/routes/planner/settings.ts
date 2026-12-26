import type express from "express";
import { AccPermissions } from "@/shared/permissions";
import { channelKey, roleKey } from "@/shared/planner";
import type { PlannerChannelsResponse, PlannerRolesResponse, PlannerMembersResponse } from "@/shared/planner";
import type { Discordbot } from "@/server/discordBot/Discordbot";
import { getSetting, setSetting } from "@/server/database/tableFunctions/settings";
import { PlannerError } from "@/server/database/tableFunctions/planner/common";
import { getDefaultSetupTime, setupTimeSetting } from "@/server/database/tableFunctions/planner";
import { getAuthFromRequest } from "../../auth";
import { checkAuth, send500Db, sendApiResponse } from "../../util";
import { isTime, parseDiscordSelection } from "./validation";
import { auditPlanner } from "./audit";
import { write } from "./transaction";
import { availableChannels, loadMembers, roleSetting, channelSetting } from "./discord";

export function registerSettings(plannerRouter: express.Router): void {
    write(
        plannerRouter,
        "/default-time",
        async ({ conn, body: { time, previous }, user }) => {
            if (!isTime(time)) throw new PlannerError("Enter a valid default setup time.");
            if (previous !== (await getDefaultSetupTime(conn)))
                throw new PlannerError("Another admin changed the default setup time. Check the new value and try again.");
            if ((await setSetting(setupTimeSetting, time, conn)).isError)
                throw new Error("Could not save default setup time.");
            await auditPlanner(conn, user, "Changed default raid setup time", `${previous} -> ${time}`);
            return {
                changes: { defaultSetupTime: time },
                notice: { type: "success", message: "Default setup time saved." },
            };
        },
        "admin"
    );

    plannerRouter.get("/channels", async (req, res) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, AccPermissions.PLANNER_MANAGE)) return;
        const setting = await getSetting(channelSetting);
        if (setting.isError) return send500Db(res);
        const channels = availableChannels(req);
        const allowed = setting.row?.svalue.split(",").filter(Boolean) ?? [];
        const admin = auth.hasPermission(AccPermissions.ADMIN);
        sendApiResponse<PlannerChannelsResponse>(res, {
            channels: channels?.filter((channel) => admin || allowed.includes(channelKey(channel))) ?? [],
            botReady: channels !== null,
            allowed,
        });
    });

    plannerRouter.get("/roles", async (req, res) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, AccPermissions.ADMIN)) return;
        const setting = await getSetting(roleSetting);
        if (setting.isError) return send500Db(res);
        const bot: Discordbot = req.app.locals.discordBot;
        const roles = bot.getServerRoles();
        sendApiResponse<PlannerRolesResponse>(res, {
            roles: roles ?? [],
            allowed: setting.row?.svalue.split(",").filter(Boolean) ?? [],
            botReady: roles !== null,
        });
    });

    plannerRouter.get("/members", async (req, res) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, AccPermissions.PLANNER_MANAGE)) return;
        const data = await loadMembers(req, res);
        if (data) sendApiResponse<PlannerMembersResponse>(res, { members: data.members });
    });

    for (const kind of ["channels", "roles"] as const) {
        const key = kind === "channels" ? channelSetting : roleSetting;
        write(
            plannerRouter,
            `/${kind}`,
            async ({ conn, body, user, req }) => {
                const { allowed, previous } = parseDiscordSelection(body);
                const setting = await getSetting(key, conn);
                if (setting.isError) throw new Error(`Could not read planner ${kind}.`);
                const current = setting.row?.svalue ?? "";
                if (previous !== current)
                    throw new PlannerError(`Another admin changed the ${kind}. Refresh and try again.`);
                const bot: Discordbot = req.app.locals.discordBot;
                const available =
                    kind === "channels" ? availableChannels(req)?.map(channelKey) : bot.getServerRoles()?.map(roleKey);
                const permitted = new Set([...current.split(","), ...(available ?? [])]);
                if (allowed.some((item) => !permitted.has(item)))
                    throw new PlannerError(`Selected Discord ${kind} unavailable. Refresh and try again.`);
                const value = allowed.join(",");
                if (value.length > 65535) throw new PlannerError(`Too many Discord ${kind}.`);
                if ((await setSetting(key, value, conn)).isError) throw new Error(`Could not save planner ${kind}.`);
                await auditPlanner(conn, user, `Updated planner ${kind}`, `Allowed ${kind}: ${allowed.length}`);
                return { changes: kind === "channels" ? { channelsChanged: true } : { rolesChanged: true } };
            },
            "admin"
        );
    }
}
