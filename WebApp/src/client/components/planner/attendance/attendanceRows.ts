import { mainCharacter, type AttendanceEntry, type AttendanceStatus, type RaidPlayer } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { LivePlanner } from "../../../data/planner";
import type { SortState } from "../SortHeader";

export const statusNames: Record<AttendanceStatus, string> = {
    absent: "Absent",
    attended: "Attended",
    benched: "Benched",
    none: "None",
};

export function cellLabel(entry?: AttendanceEntry): string {
    if (entry?.status === "attended") return entry.characterName ?? "Attended";
    return entry && entry.status !== "none" ? statusNames[entry.status] : "—";
}

export const sortableColumns = ["Class", "Player", "Attendance", "Bench"] as const;
export type Sort = SortState<(typeof sortableColumns)[number]>;

/** Gets attendance counts up to and including today. */
function getAttendanceCounts(entries?: ReadonlyMap<string, AttendanceEntry>) {
    let total = 0;
    let benched = 0;
    let attended = 0;
    const curDay = new Date();
    curDay.setHours(23, 59, 59, 999);
    const currentDayEnd = curDay.getTime();
    for (const { status, day } of entries?.values() ?? []) {
        const thisDay = new Date(day);
        if (thisDay.getTime() > currentDayEnd) continue;
        if (status === "none") continue;
        total++;
        if (status === "attended") attended++;
        if (status === "benched") benched++;
    }
    const present = attended + benched;
    const percent = total ? Math.round((present / total) * 1000) / 10 : 0;
    return { total, present, benched, percent };
}

export type AttendanceRecord = ReturnType<typeof getAttendanceCounts> & {
    player: RaidPlayer;
    name: string;
    classId: number;
    className: string;
    entries?: ReadonlyMap<string, AttendanceEntry>;
};

export function attendanceRows(players: RaidPlayer[], byPlayer: LivePlanner["attendanceByPlayer"]): AttendanceRecord[] {
    return players.map((player) => {
        const { name, classId } = mainCharacter(player);
        const entries = byPlayer.get(player.id);
        return { player, name, classId, className: classData[classId].name, entries, ...getAttendanceCounts(entries) };
    });
}

export function sortRows(records: AttendanceRecord[], sort: Sort): AttendanceRecord[] {
    return [...records].sort((a, b) => {
        let order: number;
        switch (sort.column) {
            case "Class":
                order = a.className.localeCompare(b.className);
                break;
            case "Player":
                order = a.name.localeCompare(b.name);
                break;
            case "Attendance":
                order = a.percent - b.percent;
                break;
            case "Bench":
                order = a.benched - b.benched;
                break;
        }
        return (sort.descending ? -order : order) || a.name.localeCompare(b.name);
    });
}
