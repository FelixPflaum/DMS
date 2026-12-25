import type { PlannerMember, RaidPlayer, RaidCharacter } from "@/shared/planner";
import { mainName, roleLabels } from "../PlannerControls";

export const columns = ["Player", "Discord", "Character", "Roles", "Type"] as const;

export type SortColumn = (typeof columns)[number];

type RosterRow = Record<SortColumn, string> & {
    player: RaidPlayer;
    character: RaidCharacter;
    member?: PlannerMember;
    rowSpan: number;
};

export function rosterRows(
    players: RaidPlayer[],
    members: Map<string, PlannerMember>,
    column: SortColumn,
    descending: boolean
): RosterRow[] {
    const rows = players.flatMap((player) => {
        const owner = mainName(player);
        const member = player.discordId ? members.get(player.discordId) : undefined;
        return player.characters.map((character) => ({
            player,
            character,
            rowSpan: 0,
            Player: owner,
            member,
            Discord: member?.name ?? "",
            Character: character.name,
            Roles: roleLabels[character.roles[0]],
            Type: character.main ? "Main" : "Alt",
        }));
    });
    rows.sort((a, b) => {
        const order = a[column].localeCompare(b[column]);
        if (order) return descending ? -order : order;
        return (
            a.Player.localeCompare(b.Player) ||
            Number(b.character.main) - Number(a.character.main) ||
            a.Character.localeCompare(b.Character)
        );
    });
    let first = 0;
    rows.forEach((row, index) => {
        if (row.player.id !== rows[first].player.id) first = index;
        rows[first].rowSpan++;
    });
    return rows;
}
