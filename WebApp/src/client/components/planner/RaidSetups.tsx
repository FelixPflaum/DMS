import { config } from "../../config";
import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import type { AttendanceEntry, RaidCharacter, RaidPlayer, RaidRole, RaidSetup, RaidSlot, SlotEdit } from "@/shared/planner";
import { benchPositions, benchStart, raidRoles } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { PlannerActions } from "./PlannerControls";
import { CharacterLabel, formatDayHeader, localDay, mainName, PlannerDialog, roleLabels } from "./PlannerControls";
import styles from "../../styles/pagePlanner.module.css";

import type { LivePlanner } from "../../data/planner";
type Props = PlannerActions &
    Pick<LivePlanner, "attendance" | "players" | "setups"> & {
        admin: boolean;
        selectedId?: number;
    };
type PoolCharacter = { player: RaidPlayer; character: RaidCharacter };
type DragSource = { character: RaidCharacter } | { slot: SlotEdit };
type PoolActions = {
    add: (character: RaidCharacter) => void;
    drag: (event: React.DragEvent, source: DragSource) => void;
};
type PoolSort = "player" | "name" | "class" | "role";

const groupOptions = Array.from({ length: 8 }, (_, index) => (
    <option key={index} value={index + 1}>
        {index + 1}
    </option>
));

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

function nameOrder(a: PoolCharacter, b: PoolCharacter): number {
    return a.character.name.localeCompare(b.character.name);
}

function poolGroups(available: PoolCharacter[], sort: PoolSort): [string, PoolCharacter[]][] {
    const sorted = [...available].sort(nameOrder);
    if (sort === "name") return [["Available characters", sorted]];
    if (sort === "role")
        return raidRoles.map((role) => [roleLabels[role], sorted.filter(({ character }) => character.roles.includes(role))]);
    const groups = new Map<string, PoolCharacter[]>();
    for (const entry of sorted) {
        const label = sort === "player" ? mainName(entry.player) : classData[entry.character.classId].name;
        const key = sort === "player" ? `${entry.player.id}/${label}` : label;
        const group = groups.get(key) ?? [];
        group.push(entry);
        groups.set(key, group);
    }
    return [...groups.values()]
        .map((group): [string, PoolCharacter[]] => [
            sort === "player" ? mainName(group[0].player) : classData[group[0].character.classId].name,
            group,
        ])
        .sort(([a], [b]) => a.localeCompare(b));
}

function CharacterPool({
    players,
    slots,
    absent,
    sort,
    actions,
}: {
    players: RaidPlayer[];
    slots: RaidSlot[];
    absent: Map<number, AttendanceEntry>;
    sort: PoolSort;
    actions?: PoolActions;
}): JSX.Element {
    const assigned = new Map(slots.map((slot) => [slot.playerId, slot.characterId]));
    const roster = players.flatMap((player) => player.characters.map((character) => ({ player, character })));
    const available: PoolCharacter[] = [];
    const absentCharacters: PoolCharacter[] = [];
    const otherCharacters: PoolCharacter[] = [];
    for (const item of roster) {
        const assignedCharacter = assigned.get(item.player.id);
        if (assignedCharacter === item.character.id) continue;
        if (absent.has(item.player.id)) absentCharacters.push(item);
        if (assignedCharacter) otherCharacters.push(item);
        if (!assignedCharacter && !absent.has(item.player.id)) available.push(item);
    }

    function renderGroup(label: string, characters: PoolCharacter[], key: string, blocked = false): JSX.Element | null {
        if (!characters.length) return null;
        return (
            <section key={key} className={styles.poolGroup}>
                <h4>{label}</h4>
                <ul>
                    {characters.map((item) => {
                        const { player, character } = item;
                        const absenceNote = absent.get(player.id)?.note;
                        const label = <CharacterLabel {...character} owner={character.main ? null : mainName(player)} />;
                        return (
                            <li key={character.id}>
                                {actions && !blocked && !assigned.has(player.id) ? (
                                    <button
                                        type="button"
                                        className={styles.poolButton}
                                        draggable
                                        title="Drag to a slot or double-click to add"
                                        onDragStart={(event) => actions.drag(event, { character })}
                                        onDoubleClick={() => actions.add(character)}
                                        onClick={(event) => {
                                            if (event.detail === 0) actions.add(character);
                                        }}
                                    >
                                        {label}
                                    </button>
                                ) : (
                                    label
                                )}
                                {absenceNote && <small className={styles.absenceNote}>{absenceNote}</small>}
                            </li>
                        );
                    })}
                </ul>
            </section>
        );
    }

    return (
        <div className={styles.pool}>
            {poolGroups(available, sort).map(([label, chars], index) => renderGroup(label, chars, `${sort}-${index}`))}
            {renderGroup("Absent", absentCharacters.sort(nameOrder), "absent")}
            {renderGroup("Other character in setup", otherCharacters.sort(nameOrder), "other", true)}
            {!available.length && !absentCharacters.length && !otherCharacters.length && <p>No unassigned characters.</p>}
        </div>
    );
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
    const [header, setHeader] = useState<{ title: string; day: string; original: RaidSetup }>();
    const [drag, setDrag] = useState<DragSource>();
    const [hover, setHover] = useState<number>();
    const [sort, setSort] = useState<PoolSort>("player");
    const [rolePick, setRolePick] = useState<{ character: RaidCharacter; slot: SlotEdit }>();
    const [assignedRole, setAssignedRole] = useState<RaidRole>();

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
                        {setups.map((setup) => (
                            <li key={setup.id}>
                                <button type="button" disabled={busy} onClick={() => open(setup.id)}>
                                    <time dateTime={setup.day}>{setup.day}</time>
                                    <strong>{setup.title}</strong>
                                    <span>
                                        {setup.slots.filter((slot) => slot.position < benchStart).length}/
                                        {setup.groupCount * 5} players
                                    </span>
                                    {setup.locked && <span>Locked</span>}
                                </button>
                            </li>
                        ))}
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
    const firstEmpty = [...groupPositions, ...bench].find((position) => !slotByPosition.has(position));
    const absent = new Map(
        Array.from(attendance.get(selected.day)?.values() ?? [])
            .filter((entry) => entry.status === "absent")
            .map((entry) => [entry.playerId, entry])
    );
    const absentInSetup = slots.filter((slot) => absent.has(slot.playerId));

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

    function assign(slot: SlotEdit, character: RaidCharacter, role: RaidRole): void {
        setRolePick(undefined);
        saveSlots([{ ...slot, after: { characterId: character.id, role } }]);
    }

    function pick(character: RaidCharacter, position: number | undefined): void {
        if (!canEditSlots || position === undefined) return;
        const slot = editSlot(position);
        if (character.roles.length === 1) assign(slot, character, character.roles[0]);
        else {
            setAssignedRole(undefined);
            setRolePick({ character, slot });
        }
    }

    function drop(event: React.DragEvent, position: number): void {
        if (!drag) return;
        event.preventDefault();
        event.stopPropagation();
        setHover(undefined);
        setDrag(undefined);
        if ("character" in drag) {
            pick(drag.character, position);
        } else if (position !== drag.slot.position) {
            const to = editSlot(position);
            saveSlots([
                { ...drag.slot, after: to.before },
                { ...to, after: drag.slot.before },
            ]);
        }
    }

    function renderSlot(position: number): JSX.Element {
        const slot = slotByPosition.get(position);
        const label = slot ? (
            <CharacterLabel name={slot.name} classId={slot.classId} roles={[slot.role]} owner={slot.mainName} />
        ) : (
            <span className={styles.emptySlot}>-</span>
        );
        return (
            <li
                key={position}
                className={absent.has(slot?.playerId ?? 0) ? styles.absentSlot : undefined}
                data-drop-target={hover === position ? true : undefined}
                onDragOver={(event) => {
                    if (!drag || !canEditSlots) return;
                    event.stopPropagation();
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setHover(position);
                }}
                onDrop={(event) => drop(event, position)}
            >
                {editable && slot ? (
                    <button
                        type="button"
                        className={styles.slotButton}
                        draggable={canEditSlots}
                        title="Drag to move or double-click to remove"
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
        <section>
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
                {absentInSetup.length > 0 && (
                    <p className={styles.warning} role="status">
                        Absent players in this setup:{" "}
                        {absentInSetup
                            .map((slot) =>
                                absent.get(slot.playerId)?.note
                                    ? `${slot.name} (${absent.get(slot.playerId)?.note})`
                                    : slot.name
                            )
                            .join(", ")}
                        .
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

                <section className={`${styles.raidGroup} ${styles.bench}`}>
                    <h4>Bench</h4>
                    <ol className={styles.raidGroups}>{bench.map(renderSlot)}</ol>
                </section>
                <div className={styles.toolbar}>
                    <h3>Character pool</h3>
                    <label>
                        Group by{" "}
                        <select value={sort} onChange={(event) => setSort(event.target.value as PoolSort)}>
                            <option value="player">Player</option>
                            <option value="name">Name</option>
                            <option value="class">Class</option>
                            <option value="role">Role</option>
                        </select>
                    </label>
                </div>
                <CharacterPool
                    players={players}
                    slots={slots}
                    absent={absent}
                    sort={sort}
                    actions={editable ? { add: (character) => pick(character, firstEmpty), drag: startDrag } : undefined}
                />
            </fieldset>
            {rolePick && editable && (
                <PlannerDialog title={`Assign a role to ${rolePick.character.name}`} close={() => setRolePick(undefined)}>
                    <form
                        className={styles.formFields}
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (assignedRole) assign(rolePick.slot, rolePick.character, assignedRole);
                        }}
                    >
                        <label>
                            Role{" "}
                            <select
                                required
                                value={assignedRole ?? ""}
                                onChange={(event) => setAssignedRole(event.target.value as RaidRole)}
                            >
                                <option value="">Select a role</option>
                                {rolePick.character.roles.map((role) => (
                                    <option key={role} value={role}>
                                        {roleLabels[role]}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <div className={styles.actions}>
                            <button className="button" type="submit">
                                Assign character
                            </button>
                            <button className="button" type="button" onClick={() => setRolePick(undefined)}>
                                Cancel
                            </button>
                        </div>
                    </form>
                </PlannerDialog>
            )}
        </section>
    );
}
