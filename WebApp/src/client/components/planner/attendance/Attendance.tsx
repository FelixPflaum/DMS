import { memo, useMemo, useState } from "react";
import SortHeader from "../SortHeader";
import AttendanceMenu, { type AttendanceCell } from "./AttendanceMenu";
import {
    attendanceRows,
    cellLabel,
    sortableColumns,
    sortRows,
    statusNames,
    type AttendanceRecord,
    type Sort,
} from "./attendanceRows";
import { useStickyColumns } from "./useStickyColumns";
import type { LivePlanner } from "../../../data/planner";
import type { PlannerActions } from "../usePlannerMutations";
import { ClassIcon } from "../PlannerControls";
import { formatDayHeader, shortenName } from "../formatting";
import AddDayDialog from "./AddDayDialog";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/attendance.module.css";

type Props = PlannerActions & Pick<LivePlanner, "attendanceByPlayer" | "days" | "players">;

type RowProps = Pick<Props, "days" | "canManage"> &
    AttendanceRecord & {
        onClick: (cell: AttendanceCell) => void;
    };

const AttendanceRow = memo(function AttendanceRow({
    player,
    name,
    classId,
    className,
    days,
    entries,
    canManage,
    onClick,
    percent,
    total,
    present,
    benched,
}: RowProps) {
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
                {sortableColumns.map((column) => (
                    <SortHeader key={column} column={column} sort={sort} onChange={setSort} />
                ))}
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
    const records = useMemo(() => attendanceRows(players, attendanceByPlayer), [players, attendanceByPlayer]);
    const rows = useMemo(() => sortRows(records, sort), [records, sort]);
    const hasDays = days.length > 0;
    const tableRef = useStickyColumns(hasDays);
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
                                    key={row.player.id}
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
