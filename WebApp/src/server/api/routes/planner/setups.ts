import type express from "express";
import {
    deleteSetup,
    editSetupGroups,
    editSetupSlots,
    fillSetupSlots,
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
import { channelKey } from "@/shared/planner";
import { logSetupChanges } from "@/server/database/tableFunctions/planner/setupLog";
import { assignmentEvents, headerEvents, postEvents } from "./setupLog";
import { registerSetupLog, registerMutation, writePlannerTransaction, write } from "./transaction";
import { availableChannels, manageSetupPost, checkPostChannel } from "./discord";

function channelLabel(req: express.Request) {
    return (key: string) => {
        const channel = availableChannels(req)?.find((item) => channelKey(item) === key);
        return channel ? `${channel.serverName} #${channel.channelName}` : key;
    };
}

export function registerSetups(plannerRouter: express.Router): void {
    registerSetupLog(plannerRouter);
    write(plannerRouter, "/setup/groups", async ({ conn, body, user }) => {
        const { id, previousGroupCount, groupCount, removed } = parseGroupChange(body);
        const { previous, setup } = await editSetupGroups(conn, id, previousGroupCount, groupCount, removed);
        await logSetupChanges(conn, id, user, assignmentEvents(previous, setup));
        return { changes: { setup } };
    });

    write(plannerRouter, "/setup/slots", async ({ conn, body, user }) => {
        const { id, edits } = parseSlotEdits(body);
        const { previous, setup } = await editSetupSlots(conn, id, edits);
        await logSetupChanges(conn, id, user, assignmentEvents(previous, setup));
        return { changes: { setup } };
    });

    write(plannerRouter, "/setup/fill", async ({ conn, body, user }) => {
        const { id, revision } = existingVersion(body);
        const source = existingVersion({ id: body.sourceId, revision: body.sourceRevision });
        const previous = await requireSetup(conn, id, revision);
        const setup = await fillSetupSlots(conn, previous, source.id, source.revision);
        await logSetupChanges(conn, id, user, assignmentEvents(previous, setup));
        return { changes: { setup } };
    });

    registerMutation(plannerRouter, "/setup/post", async ({ req, body, user }, res) => {
        const input = parsePost(body);
        const { setup: previous, result } = await manageSetupPost(req, input);
        await writePlannerTransaction(res, async ({ conn }) => {
            const setup = await saveDiscordPost(conn, previous, result);
            await logSetupChanges(
                conn,
                setup.id,
                user,
                postEvents(previous, setup, input.action, result.notice, channelLabel(req))
            );
            return { changes: { setup }, notice: result.notice };
        });
    });

    write(plannerRouter, "/setup/create", async ({ conn, body, user, req }) => {
        const input = parseSetupCreation(body);
        if (input.discordChannel) await checkPostChannel(req, input.discordChannel, conn);
        const { setup, addedDays } = await createSetup(conn, input);
        await logSetupChanges(conn, setup.id, user, [
            {
                action: "created",
                title: setup.title,
                day: setup.day,
                time: setup.time,
                groups: setup.groupCount,
                channel: setup.discordChannel ? channelLabel(req)(setup.discordChannel) : null,
            },
        ]);
        if (addedDays.length)
            await auditPlanner(conn, user, "Added attendance day", `${setup.day} | Raid setup #${setup.id}`);
        return { changes: { setup, addedDays } };
    });

    write(plannerRouter, "/setup/header", async ({ conn, body, user, req }) => {
        const { id, revision } = existingVersion(body);
        const details = parseSetupDetails(body);
        const current = await requireSetup(conn, id, revision);
        if (details.discordChannel && current.discordChannel !== details.discordChannel)
            await checkPostChannel(req, details.discordChannel, conn);
        const setup = await updateSetupHeader(conn, current, details);
        await logSetupChanges(conn, id, user, headerEvents(current, setup, channelLabel(req)));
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
        await logSetupChanges(conn, id, user, [{ action: "locked" }]);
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
        async ({ conn, body, user }) => {
            const { id, revision } = existingVersion(body);
            const setup = await unlockSetup(conn, id, revision);
            await logSetupChanges(conn, id, user, [{ action: "unlocked" }]);
            return { changes: { setup } };
        },
        "admin"
    );
}
