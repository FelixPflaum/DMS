import type { RaidCharacter, RaidSetup } from "@/shared/planner";

import type { LivePlanner } from "../../../data/planner";

export function discordWarning(setup: RaidSetup, detailed = false): string {
    if (setup.locked || !setup.discordPostId || setup.discordPostRevision === setup.revision) return "";
    let warning = setup.discordPostRevision == null ? "The Discord post may be outdated." : "The Discord post is outdated.";
    if (detailed) warning += " New players in setup won't see a ping on update!";
    return warning;
}

export function rosterWarning(
    setup: RaidSetup,
    attendance: LivePlanner["attendance"],
    charactersById: ReadonlyMap<string, RaidCharacter>
): string {
    const warnings = [];
    const day = attendance.get(setup.day);
    if (day && setup.slots.some(({ playerId }) => day.get(playerId)?.status === "absent")) {
        warnings.push("Setup has absent players.");
    }
    if (!setup.locked && setup.slots.some(({ characterId }) => !charactersById.has(characterId))) {
        warnings.push("Setup contains characters no longer on the roster.");
    }
    return warnings.join(" ");
}
