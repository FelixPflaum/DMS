import type { RaidSetup, DiscordPostAction, PlannerNotice } from "@/shared/planner";
import type { SetupEvent } from "@/shared/plannerSetupLog";

type ChannelLabel = (key: string) => string;

export function headerEvents(previous: RaidSetup, setup: RaidSetup, label: ChannelLabel): SetupEvent[] {
    const events: SetupEvent[] = [];
    for (const action of ["title", "day", "time"] as const) {
        if (previous[action] !== setup[action]) events.push({ action, from: previous[action], to: setup[action] });
    }
    if (previous.discordChannel !== setup.discordChannel) {
        events.push({
            action: "channel",
            from: previous.discordChannel ? label(previous.discordChannel) : "none",
            to: setup.discordChannel ? label(setup.discordChannel) : "none",
        });
    }
    return events;
}

export function postEvents(
    previous: RaidSetup,
    setup: RaidSetup,
    action: DiscordPostAction,
    notice: PlannerNotice,
    label: ChannelLabel
): SetupEvent[] {
    const events = headerEvents(previous, setup, label);
    const channel = label(previous.discordChannel!);
    if (notice.type === "success") {
        const actions = { create: "posted", update: "updated", delete: "deleted" } as const;
        events.push({ action: actions[action], channel });
    } else if (previous.discordPostId && !setup.discordPostId) {
        events.push({ action: "unlinked", channel });
    }
    return events;
}

export function assignmentEvents(previous: RaidSetup, setup: RaidSetup): SetupEvent[] {
    const events: SetupEvent[] = [];
    if (previous.groupCount !== setup.groupCount)
        events.push({ action: "groups", from: String(previous.groupCount), to: String(setup.groupCount) });
    const before = new Map(previous.slots.map((slot) => [slot.characterId, slot]));
    const after = new Map(setup.slots.map((slot) => [slot.characterId, slot]));
    const positions = new Map(previous.slots.map((slot) => [slot.position, slot]));
    for (const { characterId, position, name, classId, specId } of previous.slots) {
        const current = after.get(characterId);
        if (!current) {
            events.push({ action: "removed", name, classId, position });
            continue;
        }
        const to = current.position;
        if (position !== to) {
            const other = positions.get(to);
            if (other && after.get(other.characterId)?.position === position) {
                // Both participants see the same swap. Record it once.
                if (position < to)
                    events.push({
                        action: "swapped",
                        name,
                        classId,
                        other: other.name,
                        otherClassId: other.classId,
                        from: position,
                        to,
                    });
            } else events.push({ action: "moved", name, classId, from: position, to });
        }
        if (specId !== current.specId) events.push({ action: "spec", name, classId, from: specId, to: current.specId });
    }
    for (const { characterId, position, name, classId } of setup.slots) {
        if (!before.has(characterId)) events.push({ action: "added", name, classId, position });
    }
    return events;
}
