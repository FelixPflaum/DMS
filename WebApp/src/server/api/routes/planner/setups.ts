import type express from "express";
import {
    deleteSetup,
    editSetupGroups,
    editSetupSlots,
    requireSetup,
    recordSetupAttendance,
    saveDiscordPost,
    saveSetup,
    unlockSetup,
} from "@/server/database/tableFunctions/planner/setups";
import { saveVersion, existingVersion, parseSetup, parseGroupChange, parseSlotEdits, parsePost } from "./validation";
import { auditPlanner, auditAttendanceChange } from "./audit";
import { registerMutation, writePlannerTransaction, write } from "./transaction";
import { manageSetupPost, checkPostChannel } from "./discord";

export function registerSetups(plannerRouter: express.Router): void {
    write(plannerRouter, "/setup/groups", async ({ conn, body }) => {
        const { id, previousGroupCount, groupCount, removed } = parseGroupChange(body);
        const setup = await editSetupGroups(conn, id, previousGroupCount, groupCount, removed);
        return { changes: { setup } };
    });

    write(plannerRouter, "/setup/slots", async ({ conn, body }) => {
        const { id, edits } = parseSlotEdits(body);
        const setup = await editSetupSlots(conn, id, edits);
        return { changes: { setup } };
    });

    registerMutation(plannerRouter, "/setup/post", async ({ req, body }, res) => {
        const { setup, result } = await manageSetupPost(req, parsePost(body));
        await writePlannerTransaction(res, async ({ conn }) => ({
            changes: { setup: await saveDiscordPost(conn, setup, result) },
            notice: result.notice,
        }));
    });

    write(plannerRouter, "/setup/save", async ({ conn, body, user, req }) => {
        const { id, revision } = saveVersion(body);
        const input = parseSetup(body);
        const previous = id === null ? undefined : await requireSetup(conn, id, revision);
        if (input.discordChannel && previous?.discordChannel !== input.discordChannel)
            await checkPostChannel(req, input.discordChannel, conn);
        const { setup, addedDays } = await saveSetup(conn, previous, input);
        if (addedDays.length)
            await auditPlanner(conn, user, "Added attendance day", `${setup.day} | Raid setup #${setup.id}`);
        return { changes: { setup, addedDays } };
    });

    write(plannerRouter, "/setup/delete", async ({ conn, body, user }) => {
        const { id, revision } = existingVersion(body);
        const { notice, deletedDay } = await deleteSetup(conn, id, revision);
        if (deletedDay) await auditPlanner(conn, user, "Deleted attendance day", `${deletedDay} | Raid setup #${id}`);
        return { notice, changes: { deletedSetup: id, deletedDay } };
    });

    write(plannerRouter, "/setup/attend", async ({ conn, body, nextRevision, user }) => {
        const { id, revision } = existingVersion(body);
        const { setup, addedDays, attendance, previous, playerNames } = await recordSetupAttendance(
            conn,
            id,
            revision,
            nextRevision
        );
        if (addedDays.length) await auditPlanner(conn, user, "Added attendance day", `${setup.day} | Raid setup #${id}`);
        for (const entry of attendance) {
            await auditAttendanceChange(
                conn,
                user,
                playerNames.get(entry.playerId)!,
                previous.get(entry.playerId),
                entry,
                id
            );
        }
        return { changes: { setup, addedDays, attendance } };
    });

    write(
        plannerRouter,
        "/setup/unlock",
        async ({ conn, body }) => {
            const { id, revision } = existingVersion(body);
            const setup = await unlockSetup(conn, id, revision);
            return { changes: { setup } };
        },
        "admin"
    );
}
