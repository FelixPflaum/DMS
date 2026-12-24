import { useLayoutEffect, useRef, useState } from "react";
import { attendanceStatuses } from "@/shared/planner";
import type { AttendanceEntry, AttendanceStatus, RaidPlayer } from "@/shared/planner";
import type { LivePlanner } from "../../data/planner";
import type { PlannerActions } from "./PlannerControls";
import { mainName, PlannerDialog } from "./PlannerControls";
import AddDayDialog from "./AddDayDialog";
import styles from "../../styles/pagePlanner.module.css";

type Props = PlannerActions & Pick<LivePlanner, "attendance" | "days" | "players">;
type CellDraft = {
    revision: number;
    player: RaidPlayer;
    day: string;
    status: AttendanceStatus;
    characterId: string;
    note: string;
};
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
    onClick: (entry: AttendanceEntry | undefined, date: string, note: string | undefined, status: AttendanceStatus) => void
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
                                onClick={() => onClick(entry, date, note, status)}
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

export default function Attendance({ players, days, attendance, canManage, busy, error, mutate }: Props): JSX.Element {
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
    const [draft, setDraft] = useState<CellDraft>();
    const original = draft && attendance.get(draft.day)?.get(draft.player.id);
    const stale =
        !!draft &&
        (!days.includes(draft.day) ||
            (original?.revision ?? 0) !== draft.revision ||
            players.find((player) => player.id === draft.player.id)?.revision !== draft.player.revision);
    const visibleCharacters = draft && draft.player.characters;
    const oldCharacterMissing =
        original?.characterId && !visibleCharacters?.some((char) => char.id === original.characterId);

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
                            {players.map((player) =>
                                makePlayerRow(player, days, attendance, canManage, busy, (entry, date, note, status) => {
                                    setDraft({
                                        revision: entry?.revision ?? 0,
                                        player,
                                        day: date,
                                        status,
                                        characterId: entry?.characterId ?? "",
                                        note: note ?? "",
                                    });
                                })
                            )}
                        </tbody>
                    </table>
                    {!players.length && <p>Add roster players to record attendance.</p>}
                </div>
            ) : (
                <p>No attendance days yet.</p>
            )}
            {draft && (
                <PlannerDialog
                    title={`Attendance for ${mainName(draft.player)} on ${draft.day}`}
                    close={() => !busy && setDraft(undefined)}
                >
                    <form
                        onSubmit={async (event) => {
                            event.preventDefault();
                            if (stale) return;
                            if (
                                await mutate("/attendance/save", {
                                    revision: draft.revision,
                                    day: draft.day,
                                    playerId: draft.player.id,
                                    status: draft.status,
                                    characterId: draft.status === "attended" ? draft.characterId : null,
                                    note: draft.note,
                                })
                            )
                                setDraft(undefined);
                        }}
                    >
                        {error && <p role="alert">{error}</p>}
                        {stale && !busy && (
                            <p role="alert">
                                This entry or player changed. Cancel and reopen the cell to see the latest data.
                            </p>
                        )}
                        <fieldset className={styles.formFields} disabled={busy}>
                            <legend>Attendance entry</legend>
                            <label>
                                Status{" "}
                                <select
                                    value={draft.status}
                                    onChange={(event) =>
                                        setDraft({ ...draft, status: event.target.value as AttendanceStatus })
                                    }
                                >
                                    {attendanceStatuses.map((status) => (
                                        <option key={status} value={status}>
                                            {statusNames[status]}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            {draft.status === "attended" && (
                                <label>
                                    Character{" "}
                                    <select
                                        required
                                        value={draft.characterId}
                                        onChange={(event) => setDraft({ ...draft, characterId: event.target.value })}
                                    >
                                        <option value="">Select a character</option>
                                        {oldCharacterMissing && (
                                            <option value={original.characterId!}>{original.characterName} (removed)</option>
                                        )}
                                        {visibleCharacters?.map((character) => (
                                            <option key={character.id} value={character.id}>
                                                {character.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            <label>
                                Note{" "}
                                <textarea
                                    rows={4}
                                    maxLength={2000}
                                    value={draft.note}
                                    onChange={(event) => setDraft({ ...draft, note: event.target.value })}
                                />
                            </label>
                            <div className={styles.actions}>
                                <button className="button" disabled={stale}>
                                    Save attendance
                                </button>
                                <button type="button" className="button" onClick={() => setDraft(undefined)}>
                                    Cancel
                                </button>
                            </div>
                        </fieldset>
                    </form>
                </PlannerDialog>
            )}
        </section>
    );
}
