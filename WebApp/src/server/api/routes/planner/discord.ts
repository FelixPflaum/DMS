import type { Request, Response } from "express";
import type { PoolConnection } from "mysql2/promise";
import { channelKey } from "@/shared/planner";
import type { Discordbot } from "@/server/discordBot/Discordbot";
import { getSetting } from "@/server/database/tableFunctions/settings";
import { Logger } from "@/server/Logger";
import { PlannerError } from "@/server/database/tableFunctions/planner/common";
import { getConnection } from "@/server/database/database";
import { getSetupDiscordIds, requireSetup } from "@/server/database/tableFunctions/planner/setups";
import { SetupPostError, type SetupPostResult } from "@/server/discordBot/setupPosts";
import type { PlannerMember, PlannerRequests, RaidSetup } from "@/shared/planner";
import { send500, send500Db } from "../../util";

const logger = new Logger("API Raid Planner");
export const roleSetting = "planner_roles";
export const channelSetting = "planner_channels";

export function availableChannels(req: Request): ReturnType<Discordbot["getPostableChannels"]> {
    const bot: Discordbot = req.app.locals.discordBot;
    return bot.getPostableChannels();
}

export async function loadMembers(
    req: Request,
    res: Response
): Promise<{ allowed: string; members: PlannerMember[] } | void> {
    const setting = await getSetting(roleSetting);
    if (setting.isError) return send500Db(res);
    const allowed = setting.row?.svalue ?? "";
    const bot: Discordbot = req.app.locals.discordBot;
    try {
        return { allowed, members: await bot.getAllowedMembers(allowed) };
    } catch (error) {
        logger.logError("Could not load Discord members.", error);
        return send500(res, "Could not load Discord members. Check the bot connection and Server Members Intent.");
    }
}

async function isChannelAllowed(key: string, conn: PoolConnection): Promise<boolean> {
    const setting = await getSetting(channelSetting, conn);
    if (setting.isError) throw new Error("Could not read planner channels.");
    return setting.row?.svalue.split(",").includes(key) ?? false;
}

export async function checkPostChannel(req: Request, key: string, conn: PoolConnection): Promise<void> {
    if (!(await isChannelAllowed(key, conn))) throw new PlannerError("This Discord channel is not allowed.");
    if (!availableChannels(req)?.some((channel) => channelKey(channel) === key))
        throw new PlannerError("The Discord bot cannot post in this channel.");
}

async function prepareSetupPost({ id, revision, action }: PlannerRequests["/setup/post"]): Promise<{
    setup: RaidSetup;
    allowed: boolean;
    mentionDiscordIds: string[];
}> {
    const conn = await getConnection();
    try {
        const setup = await requireSetup(conn, id, revision);
        if (!setup.discordChannel) throw new PlannerError("Select a Discord channel first.");
        const allowed = action !== "delete" && (await isChannelAllowed(setup.discordChannel, conn));
        const mentionDiscordIds = allowed ? await getSetupDiscordIds(conn, id) : [];
        return { setup, allowed, mentionDiscordIds };
    } finally {
        conn.release();
    }
}

export async function manageSetupPost(
    req: Request,
    input: PlannerRequests["/setup/post"]
): Promise<{
    setup: RaidSetup;
    result: SetupPostResult;
}> {
    const { setup, allowed, mentionDiscordIds } = await prepareSetupPost(input);
    const bot: Discordbot = req.app.locals.discordBot;
    try {
        const result = await bot.manageSetupPost(setup, input.action, allowed, mentionDiscordIds);
        return { setup, result };
    } catch (error) {
        if (error instanceof SetupPostError) throw new PlannerError(error.message);
        throw error;
    }
}
