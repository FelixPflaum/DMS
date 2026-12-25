import type { CharacterRole } from "@/shared/wow";
import { mainCharacter, ROLE_ORDER, specRole } from "@/shared/planner";
import { useState } from "react";
import type { RaidPlayer } from "@/shared/planner";
import { RoleIcon } from "../PlannerControls";
import { roleLabels } from "../formatting";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/roster.module.css";
import type { RosterProps } from "./types";
import RosterTable from "./RosterTable";
import PlayerDialog from "./PlayerDialog";

export default function Roster(props: RosterProps): JSX.Element {
    const [editing, setEditing] = useState<RaidPlayer | null>();
    const { canManage, busy, directory, players } = props;
    const counts = new Map<CharacterRole, number>();
    for (const player of players) {
        const main = mainCharacter(player);
        const role = specRole(main.specs[0]);
        counts.set(role, (counts.get(role) ?? 0) + 1);
    }
    return (
        <section>
            <div className={common.toolbar}>
                <h2>Roster</h2>
                {canManage && (
                    <button className="button" disabled={busy} onClick={() => setEditing(null)}>
                        Add player
                    </button>
                )}
            </div>
            <div className={styles.rosterOverview}>
                <strong>Players: {players.length}</strong>
                {ROLE_ORDER.map((role) => (
                    <span key={role}>
                        <RoleIcon role={role} /> {roleLabels[role]}: {counts.get(role) ?? 0}
                    </span>
                ))}
            </div>
            {canManage && directory.error && (
                <p role="alert" className={common.warning}>
                    {directory.error}{" "}
                    <button type="button" className="button" onClick={directory.reload}>
                        Retry
                    </button>
                </p>
            )}

            <RosterTable
                players={players}
                directory={directory}
                canManage={canManage}
                busy={busy}
                mutate={props.mutate}
                open={setEditing}
            />
            {editing !== undefined && <PlayerDialog {...props} player={editing} close={() => setEditing(undefined)} />}
        </section>
    );
}
