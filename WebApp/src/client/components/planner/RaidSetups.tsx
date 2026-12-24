import { config } from "../../config";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import type { AttendanceEntry, RaidCharacter, RaidPlayer, RaidRole, RaidSetup, RaidSlot, SlotEdit } from "@/shared/planner";
import { benchPositions, benchStart } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { PlannerActions } from "./PlannerControls";
import {
    CharacterLabel,
    formatDayHeader,
    localDay,
    mainName,
    PlannerDialog,
    RoleIcons,
    roleLabels,
} from "./PlannerControls";
import styles from "../../styles/pagePlanner.module.css";

import type { LivePlanner } from "../../data/planner";
import { setupSheetText } from "../../data/planner";
type Props = PlannerActions &
    Pick<LivePlanner, "attendance" | "players" | "setups"> & {
        admin: boolean;
        selectedId?: number;
    };

type PoolChoice = { character: RaidCharacter; previous?: RaidSlot };
type RoleTarget = { slot: RaidSlot; x: number; y: number };
type DragSource = PoolChoice | { slot: SlotEdit };
type PoolActions = {
    add: (choice: PoolChoice) => void;
    drag: (event: React.DragEvent, source: DragSource) => void;
};
const poolRoles: RaidRole[] = ["tank", "heal", "dps"];
const poolTypes = ["Mains", "Alts", "Both"] as const;

const groupOptions = Array.from({ length: 8 }, (_, index) => (
    <option key={index} value={index + 1}>
        {index + 1}
    </option>
));

function ExportSetupDialog({ setup, close }: { setup: RaidSetup; close: () => void }): JSX.Element {
    const area = useRef<HTMLTextAreaElement>(null);
    const [status, setStatus] = useState("");
    const text = setupSheetText(setup);

    async function copy() {
        try {
            await navigator.clipboard.writeText(text);
            setStatus("Copied to clipboard.");
        } catch {
            area.current?.select();
            setStatus("Could not access the clipboard. Copy the selected text manually.");
        }
    }

    return (
        <PlannerDialog title="Export setup" close={close}>
            <div className={styles.formFields}>
                <textarea
                    ref={area}
                    aria-label="Setup for Google Sheets"
                    readOnly
                    wrap="off"
                    rows={7}
                    value={text}
                    onFocus={(event) => event.currentTarget.select()}
                />
                <div className={styles.actions}>
                    <button className="button" type="button" onClick={copy}>
                        Copy to clipboard
                    </button>
                    <button className="button" type="button" onClick={close}>
                        Close
                    </button>
                </div>
                {status && <span role="status">{status}</span>}
            </div>
        </PlannerDialog>
    );
}

function NewSetupDialog({
    busy,
    mutate,
    close,
    open,
}: Pick<PlannerActions, "busy" | "mutate"> & { close: () => void; open: (id: number) => void }): JSX.Element {
    const [error, setError] = useState("");
    const groups = config.wowheadBranch === "forever" ? 4 : config.wowheadBranch === "classic" ? 8 : 5;
    return (
        <PlannerDialog
            title="New setup"
            close={() => {
                if (!busy) close();
            }}
        >
            <form
                className={styles.formFields}
                onSubmit={async (event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    setError("");
                    const result = await mutate(
                        "/setup/save",
                        {
                            id: null,
                            revision: 0,
                            title: fields.get("title"),
                            day: fields.get("day"),
                            groupCount: Number(fields.get("groups")),
                            createAttendanceDay: fields.has("attendance"),
                            slots: [],
                        },
                        setError
                    );
                    if (result?.id) open(result.id);
                }}
            >
                <div className={styles.setupFields}>
                    <label>
                        Title <input required name="title" maxLength={120} disabled={busy} />
                    </label>
                    <label>
                        Date <input required name="day" type="date" defaultValue={localDay()} disabled={busy} />
                    </label>
                    <label>
                        Groups{" "}
                        <select name="groups" defaultValue={groups} disabled={busy}>
                            {groupOptions}
                        </select>
                    </label>
                </div>
                <label>
                    <input type="checkbox" name="attendance" defaultChecked disabled={busy} /> Create attendance day
                </label>
                {error && (
                    <p role="alert" className={styles.warning}>
                        {error}
                    </p>
                )}
                <div className={styles.actions}>
                    <button className="button" type="submit" disabled={busy}>
                        Create
                    </button>
                    <button className="button" type="button" disabled={busy} onClick={close}>
                        Cancel
                    </button>
                </div>
            </form>
        </PlannerDialog>
    );
}

function CharacterPool({
    players,
    slots,
    absent,
    actions,
}: {
    players: RaidPlayer[];
    slots: RaidSlot[];
    absent: Map<number, AttendanceEntry>;
    actions?: PoolActions;
}): JSX.Element {
    const [roles, setRoles] = useState<RaidRole[]>([]);
    const [type, setType] = useState<(typeof poolTypes)[number]>("Mains");
    const assigned = new Map(slots.map((slot) => [slot.playerId, slot]));
    const characters = players
        .flatMap((player) =>
            player.characters
                .filter(
                    (character) =>
                        character.id !== assigned.get(player.id)?.characterId &&
                        (type === "Both" || character.main === (type === "Mains")) &&
                        (!roles.length || character.roles.some((role) => roles.includes(role)))
                )
                .map((character) => ({ player, character, absence: absent.get(player.id) }))
        )
        .sort(
            (a, b) =>
                Number(!!a.absence) - Number(!!b.absence) ||
                poolRoles.indexOf(a.character.roles[0]) - poolRoles.indexOf(b.character.roles[0]) ||
                classData[a.character.classId].name.localeCompare(classData[b.character.classId].name) ||
                a.character.name.localeCompare(b.character.name)
        );

    function toggleRole(role: RaidRole): void {
        const next = roles.includes(role) ? roles.filter((item) => item !== role) : [...roles, role];
        setRoles(next.length === poolRoles.length ? [] : next);
    }

    return (
        <>
            <div className={styles.toolbar}>
                <h3>Character pool</h3>
                <div className={styles.poolFilters} role="group" aria-label="Main or offspec roles">
                    <button type="button" className="button" aria-pressed={!roles.length} onClick={() => setRoles([])}>
                        All roles
                    </button>
                    {poolRoles.map((role) => (
                        <button
                            type="button"
                            className="button"
                            key={role}
                            aria-pressed={roles.includes(role)}
                            onClick={() => toggleRole(role)}
                        >
                            {roleLabels[role]}
                        </button>
                    ))}
                </div>
                <div className={styles.poolFilters} role="group" aria-label="Character type">
                    {poolTypes.map((option) => (
                        <button
                            type="button"
                            className="button"
                            key={option}
                            aria-pressed={type === option}
                            onClick={() => setType(option)}
                        >
                            {option}
                        </button>
                    ))}
                </div>
            </div>
            {characters.length ? (
                <ul className={styles.pool}>
                    {characters.map(({ player, character, absence }) => {
                        const previous = assigned.get(player.id);
                        const choice = { character, previous };
                        const label = <CharacterLabel {...character} owner={character.main ? null : mainName(player)} />;
                        return (
                            <Fragment key={character.id}>
                                <li data-absent={absence ? true : undefined} data-assigned={previous ? true : undefined}>
                                    {actions ? (
                                        <button
                                            type="button"
                                            className={styles.poolButton}
                                            draggable
                                            title={
                                                previous
                                                    ? `Drag or double-click to replace ${previous.name}`
                                                    : "Drag to a slot or double-click to add"
                                            }
                                            onDragStart={(event) => actions.drag(event, choice)}
                                            onDoubleClick={() => actions.add(choice)}
                                            onClick={(event) => {
                                                if (event.detail === 0) actions.add(choice);
                                            }}
                                        >
                                            {label}
                                        </button>
                                    ) : (
                                        <div
                                            className={styles.poolButton}
                                            title={previous ? "Player already in setup" : undefined}
                                        >
                                            {label}
                                        </div>
                                    )}
                                    {absence?.note && <small className={styles.absenceNote}>{absence.note}</small>}
                                </li>
                            </Fragment>
                        );
                    })}
                </ul>
            ) : (
                <p>No characters match these filters.</p>
            )}
        </>
    );
}

function RoleMenu({
    target,
    roles,
    choose,
    close,
}: {
    target: RoleTarget;
    roles: RaidRole[];
    choose: (role: RaidRole) => void;
    close: () => void;
}): JSX.Element {
    const panel = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const menu = panel.current!;
        menu.style.left = Math.max(8, Math.min(target.x, window.innerWidth - menu.offsetWidth - 8)) + "px";
        menu.style.top = Math.max(8, Math.min(target.y, window.innerHeight - menu.offsetHeight - 8)) + "px";
        menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
    }, [target, roles]);
    useEffect(() => {
        function outside(event: PointerEvent) {
            if (!panel.current?.contains(event.target as Node)) close();
        }
        document.addEventListener("pointerdown", outside, true);
        window.addEventListener("scroll", close, true);
        window.addEventListener("resize", close);
        return () => {
            document.removeEventListener("pointerdown", outside, true);
            window.removeEventListener("scroll", close, true);
            window.removeEventListener("resize", close);
        };
    }, [close]);
    return (
        <div
            ref={panel}
            className={`${styles.attendanceMenu} ${styles.roleMenu}`}
            role="dialog"
            aria-label={`Role for ${target.slot.name}`}
            onKeyDown={(event) => {
                if (event.key === "Escape") close();
            }}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) close();
            }}
        >
            {roles.map((role) => (
                <button type="button" key={role} disabled={role === target.slot.role} onClick={() => choose(role)}>
                    <RoleIcons roles={[role]} />
                    {roleLabels[role]}
                </button>
            ))}
        </div>
    );
}

function absenceWarning(setup: RaidSetup, attendance: LivePlanner["attendance"]): string {
    const day = attendance.get(setup.day);
    if (!day) return "";
    const names = setup.slots.flatMap(({ playerId, name }) => {
        const entry = day.get(playerId);
        if (entry?.status !== "absent") return [];
        return [entry.note ? `${name} (${entry.note})` : name];
    });
    return names.length ? `Absent players in this setup: ${names.join(", ")}.` : "";
}

export default function RaidSetups({
    attendance,
    players,
    setups,
    canManage,
    busy,
    mutate,
    admin,
    selectedId,
}: Props): JSX.Element {
    const navigate = useNavigate();
    const [creating, setCreating] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [header, setHeader] = useState<{ title: string; day: string; original: RaidSetup }>();
    const [drag, setDrag] = useState<DragSource>();
    const [hover, setHover] = useState<number>();
    const [roleTarget, setRoleTarget] = useState<RoleTarget>();

    const selected = setups.find((item) => item.id === selectedId);

    const canEditSlots = canManage && !!selected && !selected.locked && !busy && !header;

    // Only an actual drop on the page removes a character. Escape also fires dragend.
    useEffect(() => {
        if (!drag) return;
        function endDrag() {
            setDrag(undefined);
            setHover(undefined);
        }
        function outsideDragOver(event: DragEvent) {
            setHover(undefined);
            if (drag && "slot" in drag && canEditSlots) {
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
            }
        }
        function outsideDrop(event: DragEvent) {
            event.preventDefault();
            endDrag();
            if (drag && "slot" in drag && canEditSlots) {
                mutate("/setup/slots", { id: selectedId, edits: [drag.slot] });
            }
        }
        document.addEventListener("dragover", outsideDragOver);
        document.addEventListener("drop", outsideDrop);
        document.addEventListener("dragend", endDrag);
        return () => {
            document.removeEventListener("dragover", outsideDragOver);
            document.removeEventListener("drop", outsideDrop);
            document.removeEventListener("dragend", endDrag);
        };
    }, [drag, canEditSlots, selectedId, mutate]);

    function open(id: number): void {
        navigate(`/raid-planner/setup/${id}`);
    }
    if (selectedId && !selected) return <Navigate to="/raid-planner/setups" replace />;
    if (!selected)
        return (
            <section>
                <div className={styles.toolbar}>
                    <h2>Raid setups</h2>
                    {canManage && (
                        <button type="button" className="button" disabled={busy} onClick={() => setCreating(true)}>
                            New setup
                        </button>
                    )}
                </div>
                {setups.length ? (
                    <ul className={styles.setupList}>
                        {setups.map((setup) => {
                            const warning = absenceWarning(setup, attendance);
                            return (
                                <li key={setup.id}>
                                    <button type="button" disabled={busy} onClick={() => open(setup.id)}>
                                        <time dateTime={setup.day}>{setup.day}</time>
                                        <strong>
                                            {setup.title}
                                            {warning && (
                                                <span className={styles.setupAbsence}>
                                                    <span aria-hidden="true">⚠︎</span> {warning}
                                                </span>
                                            )}
                                        </strong>
                                        <span>
                                            {setup.slots.filter((slot) => slot.position < benchStart).length}/
                                            {setup.groupCount * 5} players
                                        </span>
                                        {setup.locked && <span>Locked</span>}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <p>No raid setups yet.</p>
                )}
                {creating && canManage && (
                    <NewSetupDialog busy={busy} mutate={mutate} close={() => setCreating(false)} open={open} />
                )}
            </section>
        );
    const stale =
        !!header && (selected.locked || selected.title !== header.original.title || selected.day !== header.original.day);
    const editable = canManage && !selected.locked;
    const slots = selected.slots;

    const bench = benchPositions(slots);
    const groupPositions = Array.from({ length: selected.groupCount * 5 }, (_, i) => i);
    function slotName(position: number): string {
        return position >= benchStart
            ? `Bench, slot ${bench.indexOf(position) + 1}`
            : `Group ${Math.floor(position / 5) + 1}, slot ${(position % 5) + 1}`;
    }
    const slotByPosition = new Map(slots.map((slot) => [slot.position, slot]));
    const rolesByCharacter = new Map(
        players.flatMap((player) => player.characters.map((character) => [character.id, character.roles] as const))
    );
    const menuSlot = roleTarget && slotByPosition.get(roleTarget.slot.position);
    const menuRoles = menuSlot && rolesByCharacter.get(menuSlot.characterId);
    const emptyBench = bench.find((position) => !slotByPosition.has(position));
    const visibleBench = bench.length === 1 ? bench : bench.filter((position) => position !== emptyBench);
    const firstEmpty = groupPositions.find((position) => !slotByPosition.has(position)) ?? emptyBench;
    const absent = new Map(
        Array.from(attendance.get(selected.day)?.values() ?? [])
            .filter((entry) => entry.status === "absent")
            .map((entry) => [entry.playerId, entry])
    );
    const warning = absenceWarning(selected, attendance);

    function startDrag(event: React.DragEvent, source: DragSource): void {
        if (!canEditSlots) {
            event.preventDefault();
            return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-raid-character", "move");
        setDrag(source);
    }

    function editSlot(position: number): SlotEdit {
        const slot = slotByPosition.get(position);
        return { position, before: slot ? { characterId: slot.characterId, role: slot.role } : null, after: null };
    }

    function saveSlots(edits: SlotEdit[]): void {
        if (canEditSlots) mutate("/setup/slots", { id: selectedId, edits });
    }

    function pick({ character, previous }: PoolChoice, position: number | undefined): void {
        if (!canEditSlots || position === undefined) return;
        const destination = editSlot(position);
        const edits: SlotEdit[] = [{ ...destination, after: { characterId: character.id, role: character.roles[0] } }];
        if (previous) {
            const before = { characterId: previous.characterId, role: previous.role };
            if (previous.position === destination.position) edits[0].before = before;
            else edits.push({ position: previous.position, before, after: null });
        }
        saveSlots(edits);
    }

    function dragOver(event: React.DragEvent, position: number | undefined): void {
        if (!drag || !canEditSlots) return;
        event.stopPropagation();
        event.preventDefault();
        event.dataTransfer.dropEffect = position === undefined ? "none" : "move";
        setHover(position);
    }

    function drop(event: React.DragEvent, position: number | undefined): void {
        if (!drag) return;
        event.preventDefault();
        event.stopPropagation();
        setHover(undefined);
        setDrag(undefined);
        if (position === undefined) return;
        if ("character" in drag) {
            pick(drag, position);
        } else if (position !== drag.slot.position && !(position >= benchStart && drag.slot.position >= benchStart)) {
            const to = editSlot(position);
            saveSlots([
                { ...drag.slot, after: to.before },
                { ...to, after: drag.slot.before },
            ]);
        }
    }

    function renderSlot(position: number): JSX.Element {
        const slot = slotByPosition.get(position);
        const multipleRoles = slot && (rolesByCharacter.get(slot.characterId) ?? slot.roles).length > 1;
        const label = slot ? (
            <CharacterLabel
                name={slot.name}
                classId={slot.classId}
                roles={[slot.role]}
                owner={slot.mainName}
                multipleRoles={multipleRoles}
            />
        ) : (
            <span className={styles.emptySlot}>-</span>
        );
        return (
            <li
                key={position}
                className={absent.has(slot?.playerId ?? 0) ? styles.absentSlot : undefined}
                data-drop-target={hover === position ? true : undefined}
                onDragOver={position < benchStart ? (event) => dragOver(event, position) : undefined}
                onDrop={position < benchStart ? (event) => drop(event, position) : undefined}
            >
                {editable && slot ? (
                    <button
                        type="button"
                        className={styles.slotButton}
                        draggable={canEditSlots}
                        title={
                            multipleRoles
                                ? "Right-click to change role, drag to move or double-click to remove"
                                : "Drag to move or double-click to remove"
                        }
                        onContextMenu={(event) => {
                            if (!canEditSlots || !multipleRoles || !rolesByCharacter.has(slot.characterId)) return;
                            event.preventDefault();
                            setRoleTarget({ slot, x: event.clientX, y: event.clientY });
                        }}
                        aria-label={slotName(position) + ", " + slot.name}
                        onDragStart={(event) => startDrag(event, { slot: editSlot(position) })}
                        onDoubleClick={() => saveSlots([editSlot(position)])}
                        onClick={(event) => {
                            if (event.detail === 0) saveSlots([editSlot(position)]);
                        }}
                    >
                        {label}
                    </button>
                ) : (
                    <div className={styles.slotButton} aria-label={slotName(position)}>
                        {label}
                    </div>
                )}
            </li>
        );
    }

    function saveSetup({ id, revision, title, day, groupCount, slots }: RaidSetup) {
        return mutate("/setup/save", {
            id,
            revision,
            title,
            day,
            groupCount,
            createAttendanceDay: false,
            slots: slots.map(({ position, characterId, role }) => ({ position, characterId, role })),
        });
    }

    return (
        <section className={styles.setupEditor}>
            <div className={`${styles.toolbar} ${styles.setupHeader}`}>
                <button
                    type="button"
                    className={styles.setupIcon}
                    aria-label="Back to setups"
                    title="Back to setups"
                    disabled={busy}
                    onClick={() => {
                        if (header && !confirm("Discard unsaved setup changes?")) return;

                        navigate("/raid-planner/setups");
                    }}
                >
                    <svg aria-hidden="true" viewBox="0 0 24 24">
                        <path d="M15 3 6 12l9 9" />
                    </svg>
                </button>
                {header ? (
                    <form
                        className={styles.actions}
                        onSubmit={async (event) => {
                            event.preventDefault();
                            if (!editable || stale || busy) return;
                            if (!(await saveSetup({ ...selected, title: header.title, day: header.day }))) return;
                            setHeader(undefined);
                        }}
                    >
                        <input
                            aria-label="Title"
                            required
                            maxLength={120}
                            disabled={busy || stale}
                            value={header.title}
                            onChange={(event) => setHeader({ ...header, title: event.target.value })}
                        />
                        <input
                            aria-label="Date"
                            type="date"
                            required
                            disabled={busy || stale}
                            value={header.day}
                            onChange={(event) => setHeader({ ...header, day: event.target.value })}
                        />
                        <button className="button" type="submit" disabled={busy || stale || !header.title.trim()}>
                            Save
                        </button>
                        <button className="button" type="button" disabled={busy} onClick={() => setHeader(undefined)}>
                            Cancel
                        </button>
                    </form>
                ) : (
                    <>
                        <h2>{selected.title}</h2>
                        <time dateTime={selected.day}>{formatDayHeader(selected.day)}</time>
                        {editable && (
                            <button
                                type="button"
                                className={styles.setupIcon}
                                aria-label="Edit title and date"
                                title="Edit title and date"
                                disabled={busy || stale}
                                onClick={() => setHeader({ title: selected.title, day: selected.day, original: selected })}
                            >
                                <svg aria-hidden="true" viewBox="0 0 24 24">
                                    <path d="M3 21l1-5L17 3a2.83 2.83 0 0 1 4 4L8 20zM15 5l4 4" />
                                </svg>
                            </button>
                        )}
                    </>
                )}
            </div>

            {stale && !busy && (
                <div role="alert" className={styles.warning}>
                    {selected.locked
                        ? "This setup was locked."
                        : "The title or date changed. Cancel to see the latest values."}
                </div>
            )}
            <fieldset disabled={busy || stale || !!header} className={styles.setupForm}>
                <legend className={styles.srOnly}>Raid setup</legend>
                <div className={styles.toolbar}>
                    {editable && (
                        <label>
                            Groups{" "}
                            <select
                                value={selected.groupCount}
                                onChange={async (event) => {
                                    const groupCount = Number(event.target.value);
                                    const removed = slots.filter(
                                        (slot) => slot.position >= groupCount * 5 && slot.position < benchStart
                                    );
                                    if (removed.length && !confirm("Remove characters from the groups being removed?"))
                                        return;
                                    await mutate("/setup/groups", {
                                        id: selected.id,
                                        previousGroupCount: selected.groupCount,
                                        groupCount,
                                        removed: removed.map(({ position, characterId, role }) => ({
                                            position,
                                            characterId,
                                            role,
                                        })),
                                    });
                                }}
                            >
                                {groupOptions}
                            </select>
                        </label>
                    )}
                    <button className="button" type="button" onClick={() => setExporting(true)}>
                        Export
                    </button>
                    {selected.locked ? (
                        <>
                            <span>Locked</span>
                            {admin && (
                                <button
                                    type="button"
                                    className="button"
                                    onClick={() => mutate("/setup/unlock", { id: selected.id, revision: selected.revision })}
                                >
                                    Unlock setup
                                </button>
                            )}
                        </>
                    ) : (
                        canManage && (
                            <>
                                <button
                                    type="button"
                                    className="button"
                                    disabled={!slots.length}
                                    onClick={() => {
                                        if (
                                            confirm(
                                                "Mark group members as Attended and bench players as Bench for this day and lock this setup? Existing statuses for these players will be updated. Notes will be kept."
                                            )
                                        ) {
                                            mutate("/setup/attend", { id: selected.id, revision: selected.revision });
                                        }
                                    }}
                                >
                                    Set attendance from setup
                                </button>
                                <button
                                    type="button"
                                    className={`button ${styles.deleteSetup}`}
                                    onClick={async () => {
                                        if (
                                            confirm(
                                                `Delete the setup “${selected.title}” on ${selected.day}? An empty attendance day will also be removed if no other setup uses it.`
                                            )
                                        ) {
                                            const result = await mutate("/setup/delete", {
                                                id: selected.id,
                                                revision: selected.revision,
                                            });
                                            if (result) {
                                                navigate("/raid-planner/setups", { replace: true });
                                            }
                                        }
                                    }}
                                >
                                    Delete setup
                                </button>
                            </>
                        )
                    )}
                </div>
                {warning && (
                    <p className={styles.warning} role="status">
                        {warning}
                    </p>
                )}
                <div className={styles.raidGroups}>
                    {Array.from({ length: selected.groupCount }, (_, group) => (
                        <section key={group} className={styles.raidGroup}>
                            <h4>Group {group + 1}</h4>
                            <ol>{Array.from({ length: 5 }, (_, index) => renderSlot(group * 5 + index))}</ol>
                        </section>
                    ))}
                </div>

                <section
                    className={`${styles.raidGroup} ${styles.bench}`}
                    data-drop-target={hover !== undefined && hover === emptyBench ? true : undefined}
                    onDragOver={(event) => dragOver(event, emptyBench)}
                    onDrop={(event) => drop(event, emptyBench)}
                >
                    <h4>Bench</h4>
                    <ol className={styles.raidGroups}>{visibleBench.map(renderSlot)}</ol>
                </section>
                <CharacterPool
                    players={players}
                    slots={slots}
                    absent={absent}
                    actions={
                        editable
                            ? { add: (choice) => pick(choice, firstEmpty ?? choice.previous?.position), drag: startDrag }
                            : undefined
                    }
                />
            </fieldset>
            {exporting && <ExportSetupDialog setup={selected} close={() => setExporting(false)} />}
            {roleTarget &&
                canEditSlots &&
                menuSlot?.characterId === roleTarget.slot.characterId &&
                menuSlot.role === roleTarget.slot.role &&
                menuRoles &&
                menuRoles.length > 1 && (
                    <RoleMenu
                        target={roleTarget}
                        roles={menuRoles}
                        close={() => setRoleTarget(undefined)}
                        choose={(role) => {
                            setRoleTarget(undefined);
                            saveSlots([
                                { ...editSlot(menuSlot.position), after: { characterId: menuSlot.characterId, role } },
                            ]);
                        }}
                    />
                )}
        </section>
    );
}
