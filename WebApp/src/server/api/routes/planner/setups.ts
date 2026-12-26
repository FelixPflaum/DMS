import type express from "express";
import {
    deleteSetup,
    editSetupGroups,
    editSetupSlots,
    requireSetup,
    recordSetupAttendance,
    saveDiscordPost,
    createSetup,
    updateSetupHeader,
    unlockSetup,
} from "@/server/database/tableFunctions/planner/setups";
import {
    existingVersion,
    parseSetupDetails,
    parseSetupCreation,
    parseGroupChange,
    parseSlotEdits,
    parsePost,
} from "./validation";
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

    write(plannerRouter, "/setup/create", async ({ conn, body, user, req }) => {
        const input = parseSetupCreation(body);
        if (input.discordChannel) await checkPostChannel(req, input.discordChannel, conn);
        const { setup, addedDays } = await createSetup(conn, input);
        if (addedDays.length)
            await auditPlanner(conn, user, "Added attendance day", `${setup.day} | Raid setup #${setup.id}`);
        return { changes: { setup, addedDays } };
    });

    write(plannerRouter, "/setup/header", async ({ conn, body, req }) => {
        const { id, revision } = existingVersion(body);
        const details = parseSetupDetails(body);
        const current = await requireSetup(conn, id, revision);
        if (details.discordChannel && current.discordChannel !== details.discordChannel)
            await checkPostChannel(req, details.discordChannel, conn);
        const setup = await updateSetupHeader(conn, current, details);
        return { changes: { setup } };
    });

    write(plannerRouter, "/setup/delete", async ({ conn, body, user }) => {
        const { id, revision } = existingVersion(body);
        const { notice, deletedDay } = await deleteSetup(conn, id, revision);
        if (deletedDay) await auditPlanner(conn, user, "Deleted attendance day", `${deletedDay} | Raid setup #${id}`);
        return {
            notice: notice ? { type: "info", message: notice } : undefined,
            changes: { deletedSetup: id, deletedDay },
        };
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
