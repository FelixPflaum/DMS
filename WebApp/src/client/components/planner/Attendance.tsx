import { memo, useLayoutEffect, useRef, useState } from "react";
import AttendanceMenu from "./AttendanceMenu";
import type { AttendanceCell } from "./AttendanceMenu";
import type { AttendanceEntry, AttendanceStatus, RaidPlayer } from "@/shared/planner";
import type { LivePlanner } from "../../data/planner";
import type { PlannerActions } from "./PlannerControls";
import { CharacterLabel, formatDayHeader, shortenName } from "./PlannerControls";
import AddDayDialog from "./AddDayDialog";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/attendance.module.css";

type Props = Pick<PlannerActions, "canManage" | "busy" | "mutate"> &
    Pick<LivePlanner, "attendanceByPlayer" | "days" | "players">;
const statusNames: Record<AttendanceStatus, string> = {
    absent: "Absent",
    attended: "Attended",
    benched: "Benched",
    none: "None",
};

function cellLabel(entry?: AttendanceEntry): string {
    if (entry?.status === "attended") return entry.characterName ?? "Attended";
    return entry && entry.status !== "none" ? statusNames[entry.status] : "—";
}

type RowProps = Pick<Props, "days" | "canManage"> & {
    player: RaidPlayer;
    entries?: ReadonlyMap<string, AttendanceEntry>;
    onClick: (cell: AttendanceCell) => void;
};

function getAttendanceCounts(entries: RowProps["entries"]) {
    let total = 0;
    let benched = 0;
    let attended = 0;
    for (const { status } of entries?.values() ?? []) {
        if (status === "none") continue;
        total++;
        if (status === "attended") attended++;
        if (status === "benched") benched++;
    }
    return { total, attended, benched };
}

const AttendanceRow = memo(function AttendanceRow({ player, days, entries, canManage, onClick }: RowProps) {
    const main = player.characters.find((character) => character.main)!;
    const attendanceCounts = getAttendanceCounts(entries);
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
        <tr>
            <th scope="row">
                <CharacterLabel name={shortenName(main.name)} classId={main.classId} />
            </th>
            <th scope="row" style={{ backgroundColor: bgColor }}>
                {percent}% ({attendanceCounts.attended + attendanceCounts.benched}/{attendanceCounts.total})
            </th>
            <th scope="row">{attendanceCounts.benched}</th>
            {days.map((date) => {
                const entry = entries?.get(date);
                const status = entry?.status ?? "none";
                const label = `${main.name}, ${date}, ${statusNames[status]}${entry?.characterName ? `, ${entry.characterName}` : ""}${entry?.note ? `, note: ${entry.note}` : ""}`;
                const note = entry?.note;
                return (
                    <td
                        key={date}
                        className={`${styles.attendanceCell} ${status === "none" ? "" : styles[status]} ${note ? styles.hasNote : ""}`}
                    >
                        {canManage ? (
                            <button
                                className={`${common.entryButton} ${styles.cellButton}`}
                                type="button"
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
                            <span
                                className={`${common.entryButton} ${styles.cellButton}`}
                                aria-label={label}
                                tabIndex={note ? 0 : undefined}
                            >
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
});

const AttendanceHeader = memo(function AttendanceHeader({
    days,
    canManage,
    mutate,
}: Pick<Props, "days" | "canManage" | "mutate">) {
    return (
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
                                className={`${common.removeButton} ${styles.deleteDay}`}
                                aria-label={`Delete attendance day ${date}`}
                                onClick={() => {
                                    if (
                                        confirm(`Delete attendance for ${date}? All entries for this day will be removed.`)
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
    );
});

function Attendance({ players, days, attendanceByPlayer, canManage, busy, mutate }: Props): JSX.Element {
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
            attendanceByPlayer.get(cell.player.id)?.get(cell.day)?.revision !== cell.entry?.revision ||
            players.find((player) => player.id === cell.player.id)?.revision !== cell.player.revision);

    return (
        <section>
            <div className={common.toolbar}>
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
                <fieldset disabled={busy} className={styles.attendanceScroll} aria-label="Attendance records">
                    <table ref={tableRef} className={`${common.table} ${styles.attendanceTable}`}>
                        <AttendanceHeader days={days} canManage={canManage} mutate={mutate} />
                        <tbody>
                            {players.map((player) => (
                                <AttendanceRow
                                    key={player.id}
                                    player={player}
                                    days={days}
                                    entries={attendanceByPlayer.get(player.id)}
                                    canManage={canManage}
                                    onClick={setCell}
                                />
                            ))}
                        </tbody>
                    </table>
                    {!players.length && <p>Add roster players to record attendance.</p>}
                </fieldset>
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

export default memo(Attendance);
