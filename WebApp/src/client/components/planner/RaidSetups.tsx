import { useState } from "react";
import type { AttendanceEntry, RaidCharacter, RaidPlayer, RaidRole, RaidSetup, RaidSlot } from "@/shared/planner";
import { raidRoles } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { PlannerActions } from "./PlannerControls";
import { CharacterLabel, localDay, mainName, PlannerDialog, roleLabels } from "./PlannerControls";
import styles from "../../styles/pagePlanner.module.css";

import type { LivePlanner } from "../../data/planner";
type Props = PlannerActions & Pick<LivePlanner, "attendance" | "players" | "setups"> & { admin: boolean };
type PoolCharacter = { player: RaidPlayer; character: RaidCharacter };
type PoolSort = "player" | "name" | "class" | "role";
type Draft = Omit<RaidSetup, "id"> & { id: number | null; createAttendanceDay: boolean };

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
    pick,
}: {
    players: RaidPlayer[];
    slots: RaidSlot[];
    absent: Map<number, AttendanceEntry>;
    sort: PoolSort;
    pick?: (item: PoolCharacter) => void;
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
                                {pick && !blocked && !assigned.has(player.id) ? (
                                    <button type="button" className={styles.poolButton} onClick={() => pick(item)}>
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

export default function RaidSetups({ attendance, players, setups, canManage, busy, mutate, admin }: Props): JSX.Element {
    const [selectedId, setSelectedId] = useState<number>();
    const [draft, setDraft] = useState<Draft>();
    const [target, setTarget] = useState(0);
    const [sort, setSort] = useState<PoolSort>("player");
    const [rolePick, setRolePick] = useState<PoolCharacter>();
    const [assignedRole, setAssignedRole] = useState<RaidRole>();
    const today = localDay();
    const upcoming = setups.filter((setup) => setup.day >= today).sort((a, b) => a.day.localeCompare(b.day));
    const past = setups.filter((setup) => setup.day < today);
    const setupLists = [
        { label: "Upcoming", list: upcoming },
        { label: "Past", list: past },
    ];
    const selected = setups.find((setup) => setup.id === selectedId) ?? upcoming[0] ?? past[0];
    const displayed = draft ?? selected;
    const currentDraftSetup = setups.find((item) => item.id === draft?.id);
    const stale = !!draft && draft.id !== null && currentDraftSetup?.revision !== draft.revision;
    const slots = displayed?.slots ?? [];
    const slotByPosition = new Map(slots.map((slot) => [slot.position, slot]));
    const targetSlot = slotByPosition.get(target);
    const absent = new Map(
        Array.from(attendance.get(displayed?.day ?? "")?.values() ?? [])
            .filter((entry) => entry.status === "absent")
            .map((entry) => [entry.playerId, entry])
    );
    const absentInSetup = slots.filter((slot) => absent.has(slot.playerId));

    function edit(setup?: RaidSetup): void {
        if (setup) setSelectedId(setup.id);
        setTarget(0);
        setDraft(
            setup
                ? { ...setup, createAttendanceDay: false }
                : {
                      id: null,
                      revision: 0,
                      title: "",
                      day: today,
                      groupCount: 4,
                      locked: false,
                      slots: [],
                      createAttendanceDay: true,
                  }
        );
    }

    function assign({ player, character }: PoolCharacter, role: RaidRole): void {
        if (!draft || draft.slots.some((slot) => slot.playerId === player.id)) return;
        const nextSlots = draft.slots.filter((slot) => slot.position !== target);
        nextSlots.push({
            position: target,
            playerId: player.id,
            characterId: character.id,
            name: character.name,
            classId: character.classId,
            roles: character.roles,
            role,
            mainName: character.main ? null : mainName(player),
        });
        setDraft({ ...draft, slots: nextSlots });
        const nextTarget = Array.from({ length: draft.groupCount * 5 }, (_, position) => position).find(
            (position) => !nextSlots.some((slot) => slot.position === position)
        );
        if (nextTarget !== undefined) setTarget(nextTarget);
        setRolePick(undefined);
    }

    function pick(item: PoolCharacter): void {
        if (item.character.roles.length === 1) {
            assign(item, item.character.roles[0]);
        } else {
            setAssignedRole(undefined);
            setRolePick(item);
        }
    }

    return (
        <section>
            <div className={styles.toolbar}>
                <h2>Raid setups</h2>
                {selected && !draft && (
                    <label>
                        Setup{" "}
                        <select
                            value={selected.id}
                            disabled={busy}
                            onChange={(event) => setSelectedId(Number(event.target.value))}
                        >
                            {setupLists.map(
                                ({ label, list }) =>
                                    list.length > 0 && (
                                        <optgroup key={label} label={label}>
                                            {list.map((setup) => (
                                                <option key={setup.id} value={setup.id}>
                                                    {setup.day} · {setup.title}
                                                </option>
                                            ))}
                                        </optgroup>
                                    )
                            )}
                        </select>
                    </label>
                )}
                {canManage && !draft && (
                    <button className="button" disabled={busy} onClick={() => edit()}>
                        New setup
                    </button>
                )}
            </div>
            {!displayed && <p>No raid setups yet.</p>}
            {displayed && (
                <form
                    onSubmit={async (event) => {
                        event.preventDefault();
                        if (!draft || stale) return;
                        const { id, revision, title, day, groupCount, slots, createAttendanceDay } = draft;
                        const result = await mutate("/setup/save", {
                            id,
                            revision,
                            title,
                            day,
                            groupCount,
                            createAttendanceDay,
                            slots: slots.map(({ position, characterId, role }) => ({ position, characterId, role })),
                        });
                        if (result) {
                            setSelectedId(result.id);
                            setDraft(undefined);
                        }
                    }}
                >
                    {stale && !busy && (
                        <div role="alert" className={styles.warning}>
                            {currentDraftSetup?.locked ? "This setup was locked." : "This setup was edited or deleted."} Your
                            draft is shown below.
                            <button className="button" type="button" onClick={() => setDraft(undefined)}>
                                Discard draft and view latest
                            </button>
                        </div>
                    )}
                    <fieldset disabled={busy || stale} className={styles.setupForm}>
                        <legend className={styles.srOnly}>Raid setup</legend>
                        {draft ? (
                            <div className={styles.toolbar}>
                                <label>
                                    Title{" "}
                                    <input
                                        required
                                        maxLength={120}
                                        value={draft.title}
                                        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                                    />
                                </label>
                                <label>
                                    Date{" "}
                                    <input
                                        type="date"
                                        required
                                        value={draft.day}
                                        onChange={(event) => setDraft({ ...draft, day: event.target.value })}
                                    />
                                </label>
                                <label>
                                    Groups{" "}
                                    <select
                                        value={draft.groupCount}
                                        onChange={(event) => {
                                            const groupCount = Number(event.target.value);
                                            if (
                                                draft.slots.some((slot) => slot.position >= groupCount * 5) &&
                                                !confirm("Remove characters from the groups being removed?")
                                            )
                                                return;
                                            setDraft({
                                                ...draft,
                                                groupCount,
                                                slots: draft.slots.filter((slot) => slot.position < groupCount * 5),
                                            });
                                            setTarget(Math.min(target, groupCount * 5 - 1));
                                        }}
                                    >
                                        {Array.from({ length: 8 }, (_, index) => (
                                            <option key={index} value={index + 1}>
                                                {index + 1}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {draft.id === null && (
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={draft.createAttendanceDay}
                                            onChange={(event) =>
                                                setDraft({ ...draft, createAttendanceDay: event.target.checked })
                                            }
                                        />{" "}
                                        Create attendance day
                                    </label>
                                )}
                                <button className="button" type="submit">
                                    Save setup
                                </button>
                                <button className="button" type="button" onClick={() => setDraft(undefined)}>
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            selected && (
                                <>
                                    <h3>{selected.title}</h3>
                                    <div className={styles.toolbar}>
                                        <time dateTime={selected.day}>{selected.day}</time>
                                        {selected.locked ? (
                                            <>
                                                <span>Locked</span>
                                                {admin && (
                                                    <button
                                                        type="button"
                                                        className="button"
                                                        onClick={() =>
                                                            mutate("/setup/unlock", {
                                                                id: selected.id,
                                                                revision: selected.revision,
                                                            })
                                                        }
                                                    >
                                                        Unlock setup
                                                    </button>
                                                )}
                                            </>
                                        ) : (
                                            canManage && (
                                                <>
                                                    <button type="button" className="button" onClick={() => edit(selected)}>
                                                        Edit setup
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="button"
                                                        disabled={!selected.slots.length}
                                                        onClick={() => {
                                                            if (
                                                                confirm(
                                                                    "Mark the slotted players as Attended for this day and lock this setup? Existing statuses for these players will be updated. Notes will be kept."
                                                                )
                                                            ) {
                                                                mutate("/setup/attend", {
                                                                    id: selected.id,
                                                                    revision: selected.revision,
                                                                });
                                                            }
                                                        }}
                                                    >
                                                        Add to attendance
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="button"
                                                        onClick={() => {
                                                            if (
                                                                confirm(
                                                                    `Delete the setup “${selected.title}” on ${selected.day}?`
                                                                )
                                                            ) {
                                                                mutate("/setup/delete", {
                                                                    id: selected.id,
                                                                    revision: selected.revision,
                                                                });
                                                            }
                                                        }}
                                                    >
                                                        Delete setup
                                                    </button>
                                                </>
                                            )
                                        )}
                                    </div>
                                </>
                            )
                        )}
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
                            {Array.from({ length: displayed.groupCount }, (_, group) => (
                                <section key={group} className={styles.raidGroup}>
                                    <h4>Group {group + 1}</h4>
                                    <ol>
                                        {Array.from({ length: 5 }, (_, index) => {
                                            const position = group * 5 + index;
                                            const slot = slotByPosition.get(position);
                                            const label = slot ? (
                                                <CharacterLabel
                                                    name={slot.name}
                                                    classId={slot.classId}
                                                    roles={[slot.role]}
                                                    owner={slot.mainName}
                                                />
                                            ) : (
                                                <span className={styles.emptySlot}>Empty slot</span>
                                            );
                                            return (
                                                <li
                                                    key={position}
                                                    className={
                                                        absent.has(slot?.playerId ?? 0) ? styles.absentSlot : undefined
                                                    }
                                                >
                                                    {draft ? (
                                                        <button
                                                            type="button"
                                                            className={styles.slotButton}
                                                            aria-pressed={target === position}
                                                            onClick={() => setTarget(position)}
                                                        >
                                                            {label}
                                                        </button>
                                                    ) : (
                                                        label
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ol>
                                </section>
                            ))}
                        </div>
                        {draft && (
                            <div className={styles.toolbar}>
                                <strong>
                                    Group {Math.floor(target / 5) + 1}, slot {(target % 5) + 1}
                                </strong>
                                {targetSlot && (
                                    <>
                                        <button
                                            className="button"
                                            type="button"
                                            onClick={() =>
                                                setDraft({
                                                    ...draft,
                                                    slots: slots.filter((slot) => slot.position !== target),
                                                })
                                            }
                                        >
                                            Clear slot
                                        </button>
                                        <label>
                                            Move to{" "}
                                            <select
                                                value=""
                                                onChange={(event) => {
                                                    const position = Number(event.target.value);
                                                    setDraft({
                                                        ...draft,
                                                        slots: slots.map((slot) => {
                                                            if (slot.position === target) return { ...slot, position };
                                                            return slot.position === position
                                                                ? { ...slot, position: target }
                                                                : slot;
                                                        }),
                                                    });
                                                    setTarget(position);
                                                }}
                                            >
                                                <option value="" disabled>
                                                    Select slot
                                                </option>
                                                {Array.from(
                                                    { length: draft.groupCount * 5 },
                                                    (_, position) =>
                                                        position !== target && (
                                                            <option key={position} value={position}>
                                                                Group {Math.floor(position / 5) + 1}, slot{" "}
                                                                {(position % 5) + 1}
                                                            </option>
                                                        )
                                                )}
                                            </select>
                                        </label>
                                    </>
                                )}
                            </div>
                        )}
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
                            pick={draft ? pick : undefined}
                        />
                    </fieldset>
                </form>
            )}
            {rolePick && (
                <PlannerDialog title={`Assign a role to ${rolePick.character.name}`} close={() => setRolePick(undefined)}>
                    <form
                        className={styles.formFields}
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (assignedRole) assign(rolePick, assignedRole);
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
