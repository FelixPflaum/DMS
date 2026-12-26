import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GROUP_SIZE, BENCH_START } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { SetupListProps } from "./types";
import { discordWarning, rosterWarning } from "./setupWarnings";
import NewSetupDialog from "./NewSetupDialog";

export default function SetupList({
    channelWarning,
    setups,
    attendance,
    charactersById,
    channels,
    defaultSetupTime,
    canManage,
    busy,
    mutate,
}: SetupListProps): JSX.Element {
    const navigate = useNavigate();
    const [creating, setCreating] = useState(false);
    function open(id: number): void {
        navigate(`/raid-planner/setup/${id}`);
    }
    return (
        <section>
            <div className={common.toolbar}>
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
                        const warning = rosterWarning(setup, attendance, charactersById);
                        const postWarning = discordWarning(setup);
                        return (
                            <li key={setup.id}>
                                <button type="button" disabled={busy} onClick={() => open(setup.id)}>
                                    <time dateTime={`${setup.day}T${setup.time}`}>
                                        {setup.day} {setup.time}
                                    </time>
                                    <strong>
                                        {setup.title}
                                        {warning && (
                                            <span className={styles.rosterWarning}>
                                                <span aria-hidden="true">⚠︎</span> {warning}
                                            </span>
                                        )}
                                        {postWarning && (
                                            <span className={styles.postWarning}>
                                                <span aria-hidden="true">⚠︎</span> {postWarning}
                                            </span>
                                        )}
                                    </strong>
                                    <span>
                                        {setup.slots.filter((slot) => slot.position < BENCH_START).length}/
                                        {setup.groupCount * GROUP_SIZE} players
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
            {channelWarning}
            {creating && canManage && (
                <NewSetupDialog
                    defaultSetupTime={defaultSetupTime}
                    channels={channels}
                    busy={busy}
                    mutate={mutate}
                    close={() => setCreating(false)}
                    open={open}
                />
            )}
        </section>
    );
}
