import type { RaidSetup } from "@/shared/planner";

import type { LivePlanner } from "../../../data/planner";

export function discordWarning(setup: RaidSetup, detailed = false): string {
    if (setup.locked || !setup.discordPostId || setup.discordPostRevision === setup.revision) return "";
    let warning = setup.discordPostRevision == null ? "The Discord post may be outdated." : "The Discord post is outdated.";
    if (detailed) warning += " New players in setup won't see a ping on update!";
    return warning;
}

export function absenceWarning(setup: RaidSetup, attendance: LivePlanner["attendance"]): string {
    const day = attendance.get(setup.day);
    if (!day) return "";
    const absent = setup.slots.some(({ playerId }) => day.get(playerId)?.status === "absent");
    return absent ? "Setup has absent players." : "";
}
