import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { mainCharacter, MAX_NOTE_LENGTH } from "@/shared/planner";
import type { AttendanceEntry, AttendanceStatus, RaidPlayer } from "@/shared/planner";
import type { PlannerActions } from "../usePlannerMutations";
import { CharacterLabel } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/attendance.module.css";

export type AttendanceCell = {
    anchor: HTMLButtonElement;
    offset?: { x: number; y: number };
    player: RaidPlayer;
    day: string;
    entry?: AttendanceEntry;
};

type Props = Pick<PlannerActions, "busy" | "mutate"> & {
    cell: AttendanceCell;
    stale: boolean;
    close: () => void;
};

export default function AttendanceMenu({ cell, stale, busy, mutate, close }: Props): JSX.Element {
    const { anchor, offset, player, day, entry } = cell;
    const menu = useRef<HTMLDivElement>(null);
    const [note, setNote] = useState(entry?.note ?? "");
    const [choosing, setChoosing] = useState(false);
    const [error, setError] = useState("");
    const current = entry?.status ?? "none";
    const changed = note.trim() !== (entry?.note ?? "");

    useLayoutEffect(() => {
        const panel = menu.current!;
        function position() {
            const rect = anchor.getBoundingClientRect();
            const left = rect.left + (offset?.x ?? rect.width / 2);
            const below = offset ? rect.top + offset.y : rect.bottom + 4;
            const above = (offset ? below : rect.top - 4) - panel.offsetHeight;
            const top = below + panel.offsetHeight > window.innerHeight - 8 && above >= 8 ? above : below;
            panel.style.left = Math.max(8, Math.min(left, window.innerWidth - panel.offsetWidth - 8)) + "px";
            panel.style.top = Math.max(8, Math.min(top, window.innerHeight - panel.offsetHeight - 8)) + "px";
        }
        position();
        const observer = new ResizeObserver(position);
        observer.observe(panel);
        observer.observe(anchor);
        window.addEventListener("scroll", position, true);
        window.addEventListener("resize", position);
        return () => {
            observer.disconnect();
            window.removeEventListener("scroll", position, true);
            window.removeEventListener("resize", position);
        };
    }, [anchor, offset]);

    useLayoutEffect(() => {
        menu.current?.focus({ preventScroll: true });
    }, [choosing]);

    async function save(status: AttendanceStatus, characterId: string | null = null, savedNote = note) {
        if (busy || stale) return;
        setError("");
        const result = await mutate(
            "/attendance/save",
            {
                day,
                playerId: player.id,
                revision: entry?.revision ?? 0,
                status,
                characterId,
                note: savedNote,
            },
            setError
        );
        if (result) close();
    }

    function finish() {
        if (busy) return;
        if (!changed) close();
        else if (!stale) save(current, entry?.characterId ?? null);
    }

    useEffect(() => {
        function outside(event: MouseEvent) {
            if (menu.current?.contains(event.target as Node)) return;
            if (changed || busy || event.target === anchor) {
                event.preventDefault();
                event.stopPropagation();
            }
            finish();
        }
        document.addEventListener("click", outside, true);
        return () => document.removeEventListener("click", outside, true);
    });

    return (
        <div
            ref={menu}
            className={`${common.contextMenu} ${styles.attendanceMenu}`}
            role="dialog"
            tabIndex={-1}
            aria-label={`Attendance for ${mainCharacter(player).name} on ${day}`}
            onKeyDown={(event) => {
                if (event.key !== "Escape" || busy) return;
                if (choosing) setChoosing(false);
                else finish();
            }}
        >
            {choosing ? (
                <>
                    {player.characters.map((character) => (
                        <button
                            key={character.id}
                            type="button"
                            disabled={busy || stale}
                            onClick={() => save("attended", character.id)}
                        >
                            <CharacterLabel name={character.name} specId={character.specs[0]} />
                        </button>
                    ))}
                    <button type="button" disabled={busy} onClick={() => setChoosing(false)}>
                        Back
                    </button>
                </>
            ) : (
                <>
                    <button
                        type="button"
                        className={styles.attended}
                        disabled={busy || stale || current === "attended"}
                        onClick={() => {
                            if (player.characters.length > 1) setChoosing(true);
                            else save("attended", player.characters[0].id);
                        }}
                    >
                        Attended
                    </button>
                    <button
                        type="button"
                        className={styles.benched}
                        disabled={busy || stale || current === "benched"}
                        onClick={() => save("benched")}
                    >
                        Bench
                    </button>
                    <button
                        type="button"
                        className={styles.absent}
                        disabled={busy || stale || current === "absent"}
                        onClick={() => save("absent")}
                    >
                        Absent
                    </button>
                    <textarea
                        aria-label="Note"
                        placeholder="Note…"
                        rows={3}
                        maxLength={MAX_NOTE_LENGTH}
                        value={note}
                        readOnly={busy || stale}
                        onChange={(event) => setNote(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                finish();
                            }
                        }}
                    />
                    {(current !== "none" || entry?.note || note.trim()) && !stale && (
                        <button
                            className={styles.clearStatus}
                            type="button"
                            disabled={busy}
                            onClick={() => save("none", null, "")}
                        >
                            Clear status
                        </button>
                    )}
                </>
            )}
            {error && <span role="alert">{error}</span>}
            {stale && !busy && (
                <span role="alert">This cell or player changed. Reopen the cell to see the latest data.</span>
            )}
            {(stale || error) && !busy && (
                <button type="button" onClick={close}>
                    Discard and close
                </button>
            )}
        </div>
    );
}
