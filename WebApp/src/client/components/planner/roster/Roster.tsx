import type { CharacterRole } from "@/shared/wow";
import { mainCharacter, ROLE_ORDER, specRole } from "@/shared/planner";
import { useState } from "react";
import type { RaidPlayer } from "@/shared/planner";
import { RoleIcon } from "../PlannerControls";
import { roleLabels } from "../formatting";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/roster.module.css";
import { AccPermissions } from "@/shared/permissions";
import { useAuthContext } from "../../../AuthProvider";
import { usePlannerDiscord } from "../usePlannerDiscord";
import { usePlayerSuggestions } from "./usePlayerSuggestions";
import type { PlannerActions } from "../usePlannerMutations";
import RosterTable from "./RosterTable";
import PlayerDialog from "./PlayerDialog";

type Props = PlannerActions & { players: RaidPlayer[]; rolesRevision: number };

export default function Roster({ rolesRevision, ...props }: Props): JSX.Element {
    const [editing, setEditing] = useState<RaidPlayer | null>();
    const { canManage, busy, players } = props;
    const { hasPermission } = useAuthContext();
    const directory = usePlannerDiscord("members", rolesRevision, canManage);
    const suggestions = usePlayerSuggestions(canManage && hasPermission(AccPermissions.DATA_VIEW));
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

            <RosterTable {...props} directory={directory} open={setEditing} />
            {editing !== undefined && (
                <PlayerDialog
                    {...props}
                    directory={directory}
                    suggestions={suggestions}
                    player={editing}
                    close={() => setEditing(undefined)}
                />
            )}
        </section>
    );
}
