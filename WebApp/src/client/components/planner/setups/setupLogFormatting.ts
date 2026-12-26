import { BENCH_START, GROUP_SIZE } from "@/shared/planner";
import type { SetupEvent } from "@/shared/plannerSetupLog";

function day(value: string): string {
    return value.split("-").reverse().join(".");
}

export function logPosition(index: number): string {
    if (index >= BENCH_START) return `bench position ${index - BENCH_START + 1}`;
    return `group ${Math.floor(index / GROUP_SIZE) + 1} position ${(index % GROUP_SIZE) + 1}`;
}

const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "short" });
const dateTime = new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
});

export function logTimestamp(timestamp: number): string {
    return weekday.format(timestamp).replace(/\.?$/, ".") + " " + dateTime.format(timestamp).replace(",", "");
}

export function describeSetupEvent(event: Exclude<SetupEvent, { name: string }>): string {
    switch (event.action) {
        case "created":
            return `Created setup “${event.title}” on ${day(event.day)} at ${event.time} with ${event.groups} group${event.groups === 1 ? "" : "s"}${event.channel ? " in " + event.channel : ""}.`;
        case "title":
            return `Changed name from “${event.from}” to “${event.to}”.`;
        case "day":
            return `Changed date from ${day(event.from)} to ${day(event.to)}.`;
        case "time":
            return `Changed time from ${event.from} to ${event.to}.`;
        case "channel":
            return `Changed Discord channel from ${event.from} to ${event.to}.`;
        case "groups":
            return `Changed group count from ${event.from} to ${event.to}.`;
        case "posted":
            return `Posted setup to ${event.channel}.`;
        case "updated":
            return `Updated the Discord post in ${event.channel}.`;
        case "deleted":
            return `Deleted the Discord post in ${event.channel}.`;
        case "unlinked":
            return `Removed the link to the unavailable Discord post in ${event.channel}.`;
        case "locked":
            return "Recorded attendance and locked the setup.";
        case "unlocked":
            return "Unlocked the setup.";
    }
}
