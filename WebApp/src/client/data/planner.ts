import type { AttendanceEntry, PlannerData, PlannerMember, PlannerUpdate, RaidSetup } from "@/shared/planner";

export function memberLabel(member: PlannerMember): string {
    return `${member.name} (@${member.username})`;
}

export function resolveMember(members: PlannerMember[], input: string): PlannerMember | undefined {
    const text = input.trim().toLowerCase();
    const selected = members.filter((member) => memberLabel(member).toLowerCase() === text);
    if (selected.length) return selected.length === 1 ? selected[0] : undefined;
    const matches = members.filter(
        (member) => member.name.toLowerCase() === text || "@" + member.username.toLowerCase() === text
    );
    return matches.length === 1 ? matches[0] : undefined;
}

export function setupSheetText({ groupCount, slots }: RaidSetup): string {
    const names = new Map(slots.map(({ position, name }) => [position, name]));
    const rows = [];
    for (let rowNum = 0; rowNum < 5; rowNum++) {
        const row = [];
        for (let groupNum = 0; groupNum < groupCount; groupNum++) {
            row.push(names.get(groupNum * 5 + rowNum) ?? "");
        }
        rows.push(row);
    }
    // Keep each character in one text cell even if a roster name contains spreadsheet syntax.
    const cell = (name: string) => name.replace(/[\t\r\n]/g, " ").replace(/^(?=\s*[=+@-])/, "'");
    return rows.map((row) => row.map(cell).join("\t")).join("\n");
}

export type LivePlanner = Omit<PlannerData, "attendance"> & {
    attendance: Map<string, Map<number, AttendanceEntry>>;
    channelsRevision: number;
    rolesRevision: number;
};

export function indexPlanner(data: PlannerData): LivePlanner {
    const attendance: LivePlanner["attendance"] = new Map();
    for (const entry of data.attendance) {
        const cells = attendance.get(entry.day) ?? new Map<number, AttendanceEntry>();
        cells.set(entry.playerId, entry);
        attendance.set(entry.day, cells);
    }
    return { ...data, attendance, channelsRevision: data.revision, rolesRevision: data.revision };
}

// An undefined result signals a missed update and requires a fresh snapshot.
export function applyPlannerUpdate(data: LivePlanner, update: PlannerUpdate): LivePlanner | undefined {
    if (update.revision <= data.revision) return data;
    if (update.revision !== data.revision + 1) return;
    const { player, deletedPlayer, day, deletedDay, setup, deletedSetup, attendance, clearedCell } = update.changes;
    const next = { ...data, revision: update.revision };
    if (update.changes.defaultSetupTime) next.defaultSetupTime = update.changes.defaultSetupTime;
    if (update.changes.channelsChanged) next.channelsRevision = update.revision;
    if (update.changes.rolesChanged) next.rolesRevision = update.revision;
    if (player) next.players = [...data.players.filter((item) => item.id !== player.id), player];
    if (deletedPlayer) next.players = data.players.filter((item) => item.id !== deletedPlayer);
    if (setup)
        next.setups = [...data.setups.filter((item) => item.id !== setup.id), setup].sort(
            (a, b) =>
                b.day.localeCompare(a.day) || b.time.localeCompare(a.time) || a.title.localeCompare(b.title) || b.id - a.id
        );
    if (deletedSetup) next.setups = data.setups.filter((item) => item.id !== deletedSetup);
    const addedDays = update.changes.addedDays ?? (day ? [day] : []);
    if (addedDays.length) next.days = [...new Set([...data.days, ...addedDays])].sort().reverse();
    if (deletedDay) next.days = data.days.filter((item) => item !== deletedDay);
    if (attendance || clearedCell || deletedDay || deletedPlayer) {
        const byDay = new Map(data.attendance);
        next.attendance = byDay;
        const editDay = (date: string) => {
            const cells = byDay.get(date);
            if (cells && cells !== data.attendance.get(date)) return cells;
            const copy = new Map(cells);
            byDay.set(date, copy);
            return copy;
        };
        if (deletedDay) byDay.delete(deletedDay);
        if (deletedPlayer) {
            for (const [date, cells] of byDay) if (cells.has(deletedPlayer)) editDay(date).delete(deletedPlayer);
        }
        if (clearedCell) editDay(clearedCell.day).delete(clearedCell.playerId);
        for (const entry of attendance ?? []) editDay(entry.day).set(entry.playerId, entry);
    }
    return next;
}
