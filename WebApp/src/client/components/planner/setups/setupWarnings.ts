import type { RaidSetup } from "@/shared/planner";

import type { LivePlanner } from "../../../data/planner";

export function discordWarning(setup: RaidSetup): string {
    if (setup.locked || !setup.discordPostId || setup.discordPostRevision === setup.revision) return "";
    return setup.discordPostRevision == null ? "The Discord post may be outdated." : "The Discord post is outdated.";
}

export function absenceWarning(setup: RaidSetup, attendance: LivePlanner["attendance"]): string {
    const day = attendance.get(setup.day);
    if (!day) return "";
    const absent = setup.slots.some(({ playerId }) => day.get(playerId)?.status === "absent");
    return absent ? "Setup has absent players." : "";
}
