import { useState } from "react";
import type { RaidPlayer } from "@/shared/planner";
import { RoleIcons } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/roster.module.css";
import type { RosterProps } from "./types";
import RosterTable from "./RosterTable";
import PlayerDialog from "./PlayerDialog";

export default function Roster(props: RosterProps): JSX.Element {
    const [editing, setEditing] = useState<RaidPlayer | null>();
    const { canManage, busy, directory, players } = props;
    const counts = { tank: 0, heal: 0, dps: 0 };
    for (const player of players) {
        const main = player.characters.find((character) => character.main)!;
        counts[main.roles[0]]++;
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
                <span>
                    <RoleIcons roles={["tank"]} /> Tanks: {counts.tank}
                </span>
                <span>
                    <RoleIcons roles={["heal"]} /> Healers: {counts.heal}
                </span>
                <span>
                    <RoleIcons roles={["dps"]} /> DPS: {counts.dps}
                </span>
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
