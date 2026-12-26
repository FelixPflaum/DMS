import type express from "express";
import { getSetting } from "@/server/database/tableFunctions/settings";
import { PlannerError } from "@/server/database/tableFunctions/planner/common";
import { deleteRaidPlayer, getPlayers, saveRaidPlayer } from "@/server/database/tableFunctions/planner/roster";
import { existingVersion, parseRoster } from "./validation";
import { auditPlanner, describePlayer } from "./audit";
import { registerMutation, writePlannerTransaction, write } from "./transaction";
import { loadMembers, roleSetting } from "./discord";

export function registerRoster(plannerRouter: express.Router): void {
    registerMutation(plannerRouter, "/roster/save", async ({ req, body, user }, res) => {
        const { id, revision, characters, discordId } = parseRoster(body);
        // Omitted on unchanged links. Keep Discord requests outside the planner write lock.
        let verifiedRoles: string | undefined;
        if (discordId !== undefined && discordId !== null) {
            const data = await loadMembers(req, res);
            if (!data) return;
            if (!data.members.some((member) => member.id === discordId))
                throw new PlannerError("Select an allowed Discord member. Reload the planner to refresh members.");
            verifiedRoles = data.allowed;
        }
        await writePlannerTransaction(res, async ({ conn }) => {
            if (verifiedRoles !== undefined) {
                const setting = await getSetting(roleSetting, conn);
                if (setting.isError) throw new Error("Could not read planner roles.");
                if (verifiedRoles !== (setting.row?.svalue ?? ""))
                    throw new PlannerError("Discord roles changed. Reload the planner and try again.");
            }
            const { playerId, previous } = await saveRaidPlayer(conn, id, revision, characters, discordId);
            const [player] = await getPlayers(conn, playerId);
            const details = describePlayer(player);
            if (previous) {
                const before = describePlayer(previous);
                await auditPlanner(
                    conn,
                    user,
                    "Edited raid roster player",
                    `Roster player #${playerId} | Before: ${before} -> After: ${details}`
                );
            } else {
                await auditPlanner(conn, user, "Added raid roster player", `Roster player #${playerId} | ${details}`);
            }
            return { changes: { player } };
        });
    });
    write(plannerRouter, "/roster/delete", async ({ conn, body, user }) => {
        const { id, revision } = existingVersion(body);
        const [player] = await getPlayers(conn, id);
        await deleteRaidPlayer(conn, id, revision);
        await auditPlanner(conn, user, "Deleted raid roster player", `Roster player #${id} | ${describePlayer(player)}`);
        return { changes: { deletedPlayer: id } };
    });
}
