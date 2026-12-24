import { useLayoutEffect, useRef, useState } from "react";
import AttendanceMenu from "./AttendanceMenu";
import type { AttendanceCell } from "./AttendanceMenu";
import type { AttendanceEntry, AttendanceStatus, RaidPlayer } from "@/shared/planner";
import type { LivePlanner } from "../../data/planner";
import type { PlannerActions } from "./PlannerControls";
import { mainName } from "./PlannerControls";
import AddDayDialog from "./AddDayDialog";
import styles from "../../styles/pagePlanner.module.css";

type Props = PlannerActions & Pick<LivePlanner, "attendance" | "days" | "players">;
const statusNames: Record<AttendanceStatus, string> = {
    absent: "Absent",
    attended: "Attended",
    benched: "Benched",
    none: "None",
};

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });

function formatDayHeader(date: string): string {
    const weekday = weekdayFormat.format(new Date(date)).replace(/\.$/, "");
    const [year, month, day] = date.split("-");
    return `${weekday}. ${day}.${month}.${year.slice(-2)}`;
}

function cellLabel(entry?: AttendanceEntry): string {
    if (entry?.status === "attended") return entry.characterName ?? "Attended";
    return entry && entry.status !== "none" ? statusNames[entry.status] : "—";
}

function getAttendanceCounts(player: RaidPlayer, attendance: Map<string, Map<number, AttendanceEntry>>) {
    let total = 0;
    let benched = 0;
    let attended = 0;

    for (const day of attendance.values()) {
        const playerDayData = day.get(player.id);
        if (playerDayData) {
            const status = playerDayData.status;
            if (status === "none") continue;
            total++;
            if (status == "attended") {
                attended++;
            } else if (status == "benched") {
                benched++;
            }
        }
    }

    return { total, attended, benched };
}

function makePlayerRow(
    player: RaidPlayer,
    days: string[],
    attendance: Map<string, Map<number, AttendanceEntry>>,
    canManage: boolean,
    busy: boolean,
    onClick: (cell: AttendanceCell) => void
) {
    const attendanceCounts = getAttendanceCounts(player, attendance);
    const percent = attendanceCounts.total
        ? Math.round(((attendanceCounts.attended + attendanceCounts.benched) / attendanceCounts.total) * 1000) / 10
        : 0;

    let bgColor = "";
    if (attendanceCounts.total > 0) {
        if (percent > 90) {
            bgColor = "#376b2f";
        } else if (percent > 75) {
            bgColor = "#5e6b2f";
        } else if (percent > 50) {
            bgColor = "#6b562f";
        } else {
            bgColor = "#6b322f";
        }
    }

    return (
        <tr key={player.id}>
            <th scope="row">{mainName(player)}</th>
            <th scope="row" style={{ backgroundColor: bgColor }}>
                {percent}% ({attendanceCounts.attended + attendanceCounts.benched}/{attendanceCounts.total})
            </th>
            <th scope="row">{attendanceCounts.benched}</th>
            {days.map((date) => {
                const entry = attendance.get(date)?.get(player.id);
                const status = entry?.status ?? "none";
                const label = `${mainName(player)}, ${date}, ${statusNames[status]}${entry?.characterName ? `, ${entry.characterName}` : ""}${entry?.note ? `, note: ${entry.note}` : ""}`;
                const note = entry?.note;
                return (
                    <td
                        key={date}
                        className={`${styles.attendanceCell} ${status === "none" ? "" : styles[status]} ${note ? styles.hasNote : ""}`}
                    >
                        {canManage ? (
                            <button
                                className={styles.cellButton}
                                type="button"
                                disabled={busy}
                                aria-label={label}
                                aria-haspopup="dialog"
                                onClick={(event) => {
                                    const anchor = event.currentTarget;
                                    const rect = anchor.getBoundingClientRect();
                                    const offset =
                                        event.detail > 0
                                            ? { x: event.clientX - rect.left, y: event.clientY - rect.top }
                                            : undefined;
                                    onClick({ anchor, offset, player, day: date, entry });
                                }}
                            >
                                {cellLabel(entry)}
                            </button>
                        ) : (
                            <span className={styles.cellButton} aria-label={label} tabIndex={note ? 0 : undefined}>
                                {cellLabel(entry)}
                            </span>
                        )}
                        {note && (
                            <span className={styles.noteTooltip} aria-hidden="true">
                                {note}
                            </span>
                        )}
                    </td>
                );
            })}
        </tr>
    );
}

export default function Attendance({ players, days, attendance, canManage, busy, mutate }: Props): JSX.Element {
    const tableRef = useRef<HTMLTableElement>(null);
    const hasDays = days.length > 0;
    useLayoutEffect(() => {
        const table = tableRef.current;
        if (!table) return;
        const [player, attendance] = table.rows[0].cells;
        const updateOffsets = () => {
            const playerWidth = player.getBoundingClientRect().width;
            const attendanceWidth = attendance.getBoundingClientRect().width;
            table.style.setProperty("--attendance-left", `${playerWidth}px`);
            table.style.setProperty("--bench-left", `${playerWidth + attendanceWidth}px`);
        };
        updateOffsets();
        const observer = new ResizeObserver(updateOffsets);
        observer.observe(player);
        observer.observe(attendance);
        return () => observer.disconnect();
    }, [hasDays]);

    const [addingDays, setAddingDays] = useState(false);
    const [cell, setCell] = useState<AttendanceCell>();
    const stale =
        !!cell &&
        (!days.includes(cell.day) ||
            attendance.get(cell.day)?.get(cell.player.id)?.revision !== cell.entry?.revision ||
            players.find((player) => player.id === cell.player.id)?.revision !== cell.player.revision);

    return (
        <section>
            <div className={styles.toolbar}>
                <h2>Attendance</h2>
                {canManage && (
                    <button className="button" type="button" disabled={busy} onClick={() => setAddingDays(true)}>
                        Add days
                    </button>
                )}
            </div>
            {canManage && addingDays && (
                <AddDayDialog days={days} busy={busy} mutate={mutate} close={() => setAddingDays(false)} />
            )}
            {hasDays ? (
                <div className={styles.tableScroll}>
                    <table ref={tableRef} className={`${styles.table} ${styles.attendanceTable}`}>
                        <thead>
                            <tr>
                                <th scope="col">Player</th>
                                <th scope="col">Attendance</th>
                                <th scope="col">Bench</th>
                                {days.map((date) => (
                                    <th key={date} scope="col" className={styles.dateHeader}>
                                        <time dateTime={date}>{formatDayHeader(date)}</time>
                                        {canManage && (
                                            <button
                                                type="button"
                                                className={styles.deleteDay}
                                                disabled={busy}
                                                aria-label={`Delete attendance day ${date}`}
                                                onClick={() => {
                                                    if (
                                                        confirm(
                                                            `Delete attendance for ${date}? All entries for this day will be removed.`
                                                        )
                                                    ) {
                                                        mutate("/day/delete", { day: date });
                                                    }
                                                }}
                                            >
                                                ×
                                            </button>
                                        )}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {players.map((player) => makePlayerRow(player, days, attendance, canManage, busy, setCell))}
                        </tbody>
                    </table>
                    {!players.length && <p>Add roster players to record attendance.</p>}
                </div>
            ) : (
                <p>No attendance days yet.</p>
            )}
            {cell && canManage && (
                <AttendanceMenu
                    key={`${cell.player.id}/${cell.day}`}
                    cell={cell}
                    stale={stale}
                    busy={busy}
                    mutate={mutate}
                    close={() => setCell(undefined)}
                />
            )}
        </section>
    );
}
