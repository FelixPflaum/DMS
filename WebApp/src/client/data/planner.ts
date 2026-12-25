import { GROUP_SIZE } from "@/shared/planner";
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
    for (let rowNum = 0; rowNum < GROUP_SIZE; rowNum++) {
        const row = [];
        for (let groupNum = 0; groupNum < groupCount; groupNum++) {
            row.push(names.get(groupNum * GROUP_SIZE + rowNum) ?? "");
        }
        rows.push(row);
    }
    // Keep each character in one text cell even if a roster name contains spreadsheet syntax.
    const cell = (name: string) => name.replace(/[\t\r\n]/g, " ").replace(/^(?=\s*[=+@-])/, "'");
    return rows.map((row) => row.map(cell).join("\t")).join("\n");
}

export type LivePlanner = Omit<PlannerData, "attendance"> & {
    attendance: Map<string, Map<number, AttendanceEntry>>;
    attendanceByPlayer: Map<number, Map<string, AttendanceEntry>>;
    channelsRevision: number;
    rolesRevision: number;
};

// Copy each affected row or column once per batch. Untouched maps keep their identity for React.memo.
function copyIndex<K, V>(previous: Map<K, Map<V, AttendanceEntry>>) {
    const index = new Map(previous);
    function edit(key: K) {
        const cells = index.get(key);
        if (cells && cells !== previous.get(key)) return cells;
        const copy = new Map(cells);
        index.set(key, copy);
        return copy;
    }
    return { index, edit };
}

function updateAttendance(
    byDay: LivePlanner["attendance"],
    byPlayer: LivePlanner["attendanceByPlayer"],
    { attendance, clearedCell, deletedDay, deletedPlayer }: PlannerUpdate["changes"]
) {
    const days = copyIndex(byDay);
    const players = copyIndex(byPlayer);
    if (deletedDay) {
        for (const id of days.index.get(deletedDay)?.keys() ?? []) players.edit(id).delete(deletedDay);
        days.index.delete(deletedDay);
    }
    if (deletedPlayer) {
        for (const date of players.index.get(deletedPlayer)?.keys() ?? []) days.edit(date).delete(deletedPlayer);
        players.index.delete(deletedPlayer);
    }
    if (clearedCell) {
        days.edit(clearedCell.day).delete(clearedCell.playerId);
        players.edit(clearedCell.playerId).delete(clearedCell.day);
    }
    for (const entry of attendance ?? []) {
        days.edit(entry.day).set(entry.playerId, entry);
        players.edit(entry.playerId).set(entry.day, entry);
    }
    return { attendance: days.index, attendanceByPlayer: players.index };
}

export function indexPlanner(data: PlannerData): LivePlanner {
    const indexes = updateAttendance(new Map(), new Map(), { attendance: data.attendance });
    return { ...data, ...indexes, channelsRevision: data.revision, rolesRevision: data.revision };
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
    if (addedDays.some((date) => !data.days.includes(date)))
        next.days = [...new Set([...data.days, ...addedDays])].sort().reverse();
    if (deletedDay) next.days = data.days.filter((item) => item !== deletedDay);
    if (attendance?.length || clearedCell || deletedDay || deletedPlayer) {
        return { ...next, ...updateAttendance(data.attendance, data.attendanceByPlayer, update.changes) };
    }
    return next;
}
