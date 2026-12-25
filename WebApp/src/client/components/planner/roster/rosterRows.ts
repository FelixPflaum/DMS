import { mainCharacter, getSpec } from "@/shared/planner";
import { classData, type CharacterSpec } from "@/shared/wow";
import type { PlannerMember, RaidPlayer, RaidCharacter } from "@/shared/planner";
import { roleLabels } from "../formatting";

export const columns = ["Player", "Class", "Character", "Role", "Offspecs", "Type", "Discord"] as const;

export type SortColumn = (typeof columns)[number];

type RosterRow = Record<SortColumn, string> & {
    player: RaidPlayer;
    character: RaidCharacter;
    mainSpec: CharacterSpec;
    offspecs: CharacterSpec[];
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
        const owner = mainCharacter(player).name;
        const member = player.discordId ? members.get(player.discordId) : undefined;
        return player.characters.map((character) => {
            const [mainSpec, ...offspecs] = character.specs.map(getSpec);
            return {
                mainSpec,
                offspecs,
                player,
                character,
                rowSpan: 0,
                Player: owner,
                member,
                Discord: member?.name ?? "",
                Class: classData[mainSpec.class].name,
                Character: character.name,
                Role: roleLabels[mainSpec.role],
                Offspecs: offspecs.map((spec) => spec.name).join(", "),
                Type: character.main ? "Main" : "Alt",
            };
        });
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
