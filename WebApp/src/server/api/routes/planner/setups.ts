import type express from "express";
import { GROUP_SIZE, MAX_GROUPS, maxSlotPosition } from "@/shared/planner";
import type { Discordbot } from "@/server/discordBot/Discordbot";
import { SetupPostError } from "@/server/discordBot/setupPosts";
import type { SlotEdit } from "@/shared/planner";
import { Logger } from "@/server/Logger";
import { getConnection } from "@/server/database/database";
import {
    deleteSetup,
    editSetupGroups,
    editSetupSlots,
    getSetups,
    getSetupDiscordIds,
    getAttendance,
    PlannerError,
    recordSetupAttendance,
    saveDiscordPost,
    saveSetup,
    unlockSetup,
} from "@/server/database/tableFunctions/planner";
import { getAuthFromRequest } from "../../auth";
import { checkAuth, send400, send500Db } from "../../util";
import { type Body, saveVersion, existingVersion, isInteger, isCharacterId, isSpecId, parseSetup } from "./validation";
import { auditPlanner, auditAttendanceChange } from "./audit";
import { manage, writePlannerTransaction, serializeSetupWrite, writeSetup } from "./transaction";
import { isChannelAllowed, checkPostChannel } from "./discord";

const logger = new Logger("API Raid Planner");

export function registerSetups(plannerRouter: express.Router): void {
    writeSetup(plannerRouter, "/setup/groups", async ({ conn, body }) => {
        const { id, previousGroupCount, groupCount, removed } = body;
        if (
            !isInteger(id, 1) ||
            !isInteger(previousGroupCount, 1, MAX_GROUPS) ||
            !isInteger(groupCount, 1, MAX_GROUPS) ||
            !Array.isArray(removed) ||
            removed.length > Math.max(0, previousGroupCount - groupCount) * GROUP_SIZE ||
            removed.some(
                (slot) =>
                    !isInteger(slot?.position, groupCount * GROUP_SIZE, previousGroupCount * GROUP_SIZE - 1) ||
                    !isCharacterId(slot.characterId) ||
                    !isSpecId(slot.specId)
            )
        )
            throw new PlannerError("Invalid raid group change.");
        const setup = await editSetupGroups(conn, id, previousGroupCount, groupCount, removed);
        return { changes: { setup } };
    });

    writeSetup(plannerRouter, "/setup/slots", async ({ conn, body }) => {
        const { id, edits } = body;
        const validSlot = (slot: SlotEdit["before"]) =>
            slot === null || (isCharacterId(slot?.characterId) && isSpecId(slot?.specId));
        if (
            !isInteger(id, 1) ||
            !Array.isArray(edits) ||
            !isInteger(edits.length, 1, 2) ||
            edits.some(
                (edit) => !isInteger(edit?.position, 0, maxSlotPosition) || !validSlot(edit.before) || !validSlot(edit.after)
            ) ||
            new Set(edits.map((edit) => edit.position)).size !== edits.length
        )
            throw new PlannerError("Invalid raid slot changes.");
        await editSetupSlots(conn, id, edits);
        const [setup] = await getSetups(conn, id);
        return { changes: { setup } };
    });

    plannerRouter.post("/setup/post", async (req, res) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, manage)) return;
        const { id, revision, action } = (req.body ?? {}) as Body;
        if (
            !isInteger(id, 1) ||
            !isInteger(revision, 1) ||
            (action !== "create" && action !== "update" && action !== "delete")
        )
            return send400(res, "Invalid Discord post request.");

        await serializeSetupWrite(id, async () => {
            try {
                const conn = await getConnection();
                let setup;
                let allowed = false;
                let mentionDiscordIds: string[] = [];
                try {
                    [setup] = await getSetups(conn, id);
                    if (!setup || setup.revision !== revision)
                        throw new PlannerError("The setup changed. Check the latest version and try again.");
                    if (!setup.discordChannel) throw new PlannerError("Select a Discord channel first.");
                    if (action !== "delete") allowed = await isChannelAllowed(setup.discordChannel, conn);
                    if (allowed) mentionDiscordIds = await getSetupDiscordIds(conn, id);
                } finally {
                    conn.release();
                }
                const bot: Discordbot = req.app.locals.discordBot;
                const result = await bot.manageSetupPost(setup, action, allowed, mentionDiscordIds);
                await writePlannerTransaction(res, async ({ conn: connection }) => ({
                    changes: { setup: await saveDiscordPost(connection, setup, result) },
                    notice: result.notice,
                }));
            } catch (error) {
                if (error instanceof PlannerError || error instanceof SetupPostError) return send400(res, error.message);
                logger.logError("Failed to prepare Discord post.", error);
                send500Db(res);
            }
        });
    });

    writeSetup(plannerRouter, "/setup/save", async ({ conn, body, user, req }) => {
        const { id, revision } = saveVersion(body);
        const input = parseSetup(body);
        if (input.discordChannel && (id === null || (await getSetups(conn, id))[0]?.discordChannel !== input.discordChannel))
            await checkPostChannel(req, input.discordChannel, conn);
        const { setupId, addedDays } = await saveSetup(conn, id, revision, input);
        if (addedDays.length)
            await auditPlanner(conn, user, "Added attendance day", `${input.day} | Raid setup #${setupId}`);
        const [setup] = await getSetups(conn, setupId);
        return { id: setupId, changes: { setup, day: input.createAttendanceDay ? setup.day : undefined } };
    });

    writeSetup(plannerRouter, "/setup/delete", async ({ conn, body, user }) => {
        const { id, revision } = existingVersion(body);
        const { notice, deletedDay } = await deleteSetup(conn, id, revision);
        if (deletedDay) await auditPlanner(conn, user, "Deleted attendance day", `${deletedDay} | Raid setup #${id}`);
        return { notice, changes: { deletedSetup: id, deletedDay } };
    });
    writeSetup(plannerRouter, "/setup/attend", async ({ conn, body, nextRevision, user }) => {
        const { id, revision } = existingVersion(body);
        const { addedDays, previous, playerNames } = await recordSetupAttendance(conn, id, revision, nextRevision);
        const [setup] = await getSetups(conn, id);
        if (addedDays.length) await auditPlanner(conn, user, "Added attendance day", `${setup.day} | Raid setup #${id}`);
        const attendance = (await getAttendance(conn, setup.day)).filter((entry) => entry.revision === nextRevision);
        const byPlayer = new Map(previous.map((entry) => [entry.playerId, entry]));
        for (const entry of attendance) {
            await auditAttendanceChange(
                conn,
                user,
                playerNames.get(entry.playerId)!,
                byPlayer.get(entry.playerId),
                entry,
                id
            );
        }
        return { changes: { setup, day: setup.day, attendance } };
    });
    writeSetup(
        plannerRouter,
        "/setup/unlock",
        async ({ conn, body }) => {
            const { id, revision } = existingVersion(body);
            await unlockSetup(conn, id, revision);
            const [setup] = await getSetups(conn, id);
            return { changes: { setup } };
        },
        "admin"
    );
}
