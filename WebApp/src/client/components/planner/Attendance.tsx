import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import AttendanceMenu from "./AttendanceMenu";
import type { AttendanceCell } from "./AttendanceMenu";
import type { AttendanceEntry, AttendanceStatus, RaidPlayer } from "@/shared/planner";
import { getSpec } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { LivePlanner } from "../../data/planner";
import type { PlannerActions } from "./PlannerControls";
import { ClassIcon, formatDayHeader, shortenName } from "./PlannerControls";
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

const sortableColumns = ["Class", "Player", "Attendance", "Bench"] as const;
type Sort = { column: (typeof sortableColumns)[number]; descending: boolean };

function playerInfo(player: RaidPlayer) {
    const main = player.characters.find((character) => character.main)!;
    const classId = getSpec(main.specs[0]).class;
    return { player, name: main.name, classId, className: classData[classId].name };
}

type RowProps = Pick<Props, "days" | "canManage"> &
    ReturnType<typeof getAttendanceCounts> & {
        info: ReturnType<typeof playerInfo>;
        entries?: ReadonlyMap<string, AttendanceEntry>;
        onClick: (cell: AttendanceCell) => void;
    };

function getAttendanceCounts(entries?: ReadonlyMap<string, AttendanceEntry>) {
    let total = 0;
    let benched = 0;
    let attended = 0;
    for (const { status } of entries?.values() ?? []) {
        if (status === "none") continue;
        total++;
        if (status === "attended") attended++;
        if (status === "benched") benched++;
    }
    const present = attended + benched;
    const percent = total ? Math.round((present / total) * 1000) / 10 : 0;
    return { total, present, benched, percent };
}

const AttendanceRow = memo(function AttendanceRow({
    info,
    days,
    entries,
    canManage,
    onClick,
    percent,
    total,
    present,
    benched,
}: RowProps) {
    const { player, name, classId, className } = info;
    let bgColor = "";
    if (total > 0) {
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
                <ClassIcon name={className} />
            </th>
            <th scope="row" className={`classId${classId}`}>
                {shortenName(name)}
            </th>
            <th scope="row" style={{ backgroundColor: bgColor }}>
                {percent}% ({present}/{total})
            </th>
            <th scope="row">{benched}</th>
            {days.map((date) => {
                const entry = entries?.get(date);
                const status = entry?.status ?? "none";
                const label = `${name}, ${date}, ${statusNames[status]}${entry?.characterName ? `, ${entry.characterName}` : ""}${entry?.note ? `, note: ${entry.note}` : ""}`;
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
    sort,
    setSort,
}: Pick<Props, "days" | "canManage" | "mutate"> & { sort: Sort; setSort: (sort: Sort) => void }) {
    return (
        <thead>
            <tr>
                {sortableColumns.map((column) => {
                    const active = sort.column === column;
                    return (
                        <th
                            key={column}
                            scope="col"
                            aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}
                        >
                            <button
                                type="button"
                                className={common.sortHeader}
                                aria-label={column}
                                title={`Sort by ${column.toLowerCase()}`}
                                onClick={() => setSort({ column, descending: active && !sort.descending })}
                            >
                                {column === "Class" ? "📜" : column}{" "}
                                <span aria-hidden="true">{active ? (sort.descending ? "↓" : "↑") : "↕"}</span>
                            </button>
                        </th>
                    );
                })}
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
    const [sort, setSort] = useState<Sort>({ column: "Player", descending: false });
    const identities = useMemo(() => players.map(playerInfo), [players]);
    const records = useMemo(
        () =>
            identities.map((info) => {
                const entries = attendanceByPlayer.get(info.player.id);
                return { info, entries, ...getAttendanceCounts(entries) };
            }),
        [identities, attendanceByPlayer]
    );
    const rows = useMemo(() => {
        return [...records].sort((a, b) => {
            let order: number;
            switch (sort.column) {
                case "Class":
                    order = a.info.className.localeCompare(b.info.className);
                    break;
                case "Player":
                    order = a.info.name.localeCompare(b.info.name);
                    break;
                case "Attendance":
                    order = a.percent - b.percent;
                    break;
                case "Bench":
                    order = a.benched - b.benched;
                    break;
            }
            return (sort.descending ? -order : order) || a.info.name.localeCompare(b.info.name);
        });
    }, [records, sort]);
    const tableRef = useRef<HTMLTableElement>(null);
    const hasDays = days.length > 0;
    useLayoutEffect(() => {
        const table = tableRef.current;
        if (!table) return;
        const [classHeader, player, attendance] = table.rows[0].cells;
        const updateOffsets = () => {
            const classWidth = classHeader.getBoundingClientRect().width;
            const playerWidth = player.getBoundingClientRect().width;
            const attendanceWidth = attendance.getBoundingClientRect().width;
            table.style.setProperty("--player-left", `${classWidth}px`);
            table.style.setProperty("--attendance-left", `${classWidth + playerWidth}px`);
            table.style.setProperty("--bench-left", `${classWidth + playerWidth + attendanceWidth}px`);
        };
        updateOffsets();
        const observer = new ResizeObserver(updateOffsets);
        observer.observe(classHeader);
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
                        <AttendanceHeader sort={sort} setSort={setSort} days={days} canManage={canManage} mutate={mutate} />
                        <tbody>
                            {rows.map((row) => (
                                <AttendanceRow
                                    key={row.info.player.id}
                                    {...row}
                                    days={days}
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
