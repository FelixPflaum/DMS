import type express from "express";
import { getSetting } from "@/server/database/tableFunctions/settings";
import { deleteRaidPlayer, getPlayers, PlannerError, saveRaidPlayer } from "@/server/database/tableFunctions/planner";
import { getAuthFromRequest } from "../../auth";
import { checkAuth, send400 } from "../../util";
import { type Body, saveVersion, existingVersion, parseCharacter } from "./validation";
import { auditPlanner, describePlayer } from "./audit";
import { manage, writePlannerTransaction, write } from "./transaction";
import { loadMembers, roleSetting } from "./discord";

export function registerRoster(plannerRouter: express.Router): void {
    plannerRouter.post("/roster/save", async (req, res) => {
        const auth = await getAuthFromRequest(req);
        if (!checkAuth(res, auth, manage)) return;
        const body = req.body as Body;
        if (!body || typeof body !== "object" || Array.isArray(body)) return send400(res, "Invalid roster request.");
        const { discordId } = body;
        // Omitted on unchanged links. Keep Discord requests outside the planner write lock.
        let verifiedRoles: string | undefined;
        if (discordId !== undefined && discordId !== null) {
            if (typeof discordId !== "string" || !/^[1-9]\d{0,19}$/.test(discordId))
                return send400(res, "Invalid Discord ID.");
            const data = await loadMembers(req, res);
            if (!data) return;
            if (!data.members.some((member) => member.id === discordId))
                return send400(res, "Select an allowed Discord member. Reload the planner to refresh members.");
            verifiedRoles = data.allowed;
        }
        const user = auth.user;
        await writePlannerTransaction(res, async ({ conn }) => {
            if (verifiedRoles !== undefined) {
                const setting = await getSetting(roleSetting, conn);
                if (setting.isError) throw new Error("Could not read planner roles.");
                if (verifiedRoles !== (setting.row?.svalue ?? ""))
                    throw new PlannerError("Discord roles changed. Reload the planner and try again.");
            }
            const { id, revision } = saveVersion(body);
            if (!Array.isArray(body.characters) || !body.characters.length)
                throw new PlannerError("Add at least one character.");
            const characters = body.characters.map(parseCharacter);
            if (characters.filter((character) => character.main).length !== 1)
                throw new PlannerError("Select exactly one main character.");
            const [previous] = id === null ? [] : await getPlayers(conn, id);
            const playerId = await saveRaidPlayer(
                conn,
                id,
                revision,
                characters,
                discordId === undefined ? (previous?.discordId ?? null) : discordId
            );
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
            return { id: playerId, changes: { player } };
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
