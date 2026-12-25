import { useState } from "react";
import { characterRoles, GROUP_SIZE, benchPositions, benchStart } from "@/shared/planner";
import type { PlannerActions } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { EditorProps, RoleTarget } from "./types";
import { absenceWarning } from "./setupWarnings";
import { changeRole } from "./setupEdits";
import { useSetupDrag } from "./useSetupDrag";
import SetupSlot from "./SetupSlot";
import RoleMenu from "./RoleMenu";
import CharacterPool from "./CharacterPool";

type Props = PlannerActions & Pick<EditorProps, "selected" | "players" | "attendance"> & { editingHeader: boolean };

export default function SetupGroups({
    selected,
    players,
    attendance,
    editingHeader,
    busy,
    canManage,
    mutate,
}: Props): JSX.Element {
    const [roleTarget, setRoleTarget] = useState<RoleTarget>();
    const editable = canManage && !selected.locked;
    const slots = selected.slots;
    const canEditSlots = editable && !busy && !editingHeader;
    const bench = benchPositions(slots);
    const groupPositions = Array.from({ length: selected.groupCount * GROUP_SIZE }, (_, i) => i);
    function slotName(position: number): string {
        return position >= benchStart
            ? `Bench, slot ${bench.indexOf(position) + 1}`
            : `Group ${Math.floor(position / GROUP_SIZE) + 1}, slot ${(position % GROUP_SIZE) + 1}`;
    }
    const slotByPosition = new Map(slots.map((slot) => [slot.position, slot]));
    const charactersById = new Map(
        players.flatMap((player) => player.characters.map((character) => [character.id, character] as const))
    );
    const menuSlot = roleTarget && slotByPosition.get(roleTarget.slot.position);
    const menuCharacter = menuSlot && charactersById.get(menuSlot.characterId);
    const menuRoles = menuCharacter && characterRoles(menuCharacter);
    const emptyBench = bench.find((position) => !slotByPosition.has(position));
    const visibleBench = bench.length === 1 ? bench : bench.filter((position) => position !== emptyBench);
    const firstEmpty = groupPositions.find((position) => !slotByPosition.has(position)) ?? emptyBench;
    const absent = new Map(
        Array.from(attendance.get(selected.day)?.values() ?? [])
            .filter((entry) => entry.status === "absent")
            .map((entry) => [entry.playerId, entry])
    );
    const absence = absenceWarning(selected, attendance);

    const drag = useSetupDrag(selected.id, slotByPosition, canEditSlots, mutate);
    const { hover, dragOver, drop, pick, startDrag, saveSlots } = drag;
    function renderSlot(position: number): JSX.Element {
        const slot = slotByPosition.get(position);
        return (
            <SetupSlot
                key={position}
                position={position}
                slot={slot}
                slotName={slotName(position)}
                absent={!!slot && absent.has(slot.playerId)}
                character={slot && charactersById.get(slot.characterId)}
                editable={editable}
                canEditSlots={canEditSlots}
                setRoleTarget={setRoleTarget}
                drag={drag}
            />
        );
    }
    return (
        <>
            {absence && (
                <p className={common.warning} role="status">
                    {absence}
                </p>
            )}
            <div className={styles.raidGroups}>
                {Array.from({ length: selected.groupCount }, (_, group) => (
                    <section key={group} className={styles.raidGroup}>
                        <h4>Group {group + 1}</h4>
                        <ol>{Array.from({ length: GROUP_SIZE }, (_, index) => renderSlot(group * GROUP_SIZE + index))}</ol>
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
                            saveSlots([changeRole(menuSlot, role)]);
                        }}
                    />
                )}
        </>
    );
}
