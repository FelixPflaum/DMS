import { useNavigate } from "react-router-dom";
import { GROUP_SIZE, BENCH_START } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { SetupActions, PostAction } from "./types";
import { groupOptions } from "./SetupFields";
import { discordWarning } from "./setupWarnings";

type Props = SetupActions & {
    channels: Map<string, string>;
    admin: boolean;
    loading: boolean;
    botReady: boolean;
    onLog: () => void;
    onExport: () => void;
    onFill: () => void;
    post: PostAction;
};

export default function SetupToolbar({
    setup,
    channels,
    canManage,
    admin,
    mutate,
    loading,
    botReady,
    onLog,
    onExport,
    onFill,
    post,
}: Props): JSX.Element {
    const navigate = useNavigate();
    const editable = canManage && !setup.locked;
    const slots = setup.slots;
    const postWarning = discordWarning(setup, true);

    async function changeGroupCount(groupCount: number): Promise<void> {
        const removed = slots.filter((slot) => slot.position >= groupCount * GROUP_SIZE && slot.position < BENCH_START);
        if (removed.length && !confirm("Remove characters from the groups being removed?")) return;
        await mutate("/setup/groups", {
            id: setup.id,
            previousGroupCount: setup.groupCount,
            groupCount,
            removed: removed.map(({ position, characterId, specId }) => ({
                position,
                characterId,
                specId,
            })),
        });
    }

    async function deleteSetup(): Promise<void> {
        const prompt = `Delete the setup “${setup.title}” on ${setup.day} at ${setup.time}${setup.discordPostId ? " and its Discord post" : ""}? An empty attendance day will also be removed if no other setup uses it.`;
        let revision = setup.revision;
        if (setup.discordPostId) {
            const deleted = await post("delete", prompt);
            if (!deleted?.changes.setup) return;
            revision = deleted.changes.setup.revision;
        } else if (!confirm(prompt)) return;
        const result = await mutate("/setup/delete", { id: setup.id, revision });
        if (result) navigate("/raid-planner/setups", { replace: true });
    }
    return (
        <>
            <div className={common.toolbar}>
                {editable && (
                    <label>
                        Groups{" "}
                        <select value={setup.groupCount} onChange={(event) => changeGroupCount(Number(event.target.value))}>
                            {groupOptions}
                        </select>
                    </label>
                )}
                <button className="button" type="button" onClick={onExport}>
                    Export
                </button>
                {canManage && (
                    <>
                        <button type="button" className="button" aria-haspopup="dialog" onClick={onFill}>
                            Fill slots from setup
                        </button>
                        <button
                            className={styles.setupIcon}
                            type="button"
                            onClick={onLog}
                            title="View setup log"
                            aria-label="View setup log"
                            aria-haspopup="dialog"
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M3 4v5h5M3.5 9a9 9 0 1 1 0 6M12 7v5l3 2" />
                            </svg>
                        </button>
                    </>
                )}
                {setup.locked ? (
                    <>
                        <span>Locked</span>
                        {admin && (
                            <button
                                type="button"
                                className="button"
                                onClick={() => mutate("/setup/unlock", { id: setup.id, revision: setup.revision })}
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
                                        mutate("/setup/attend", { id: setup.id, revision: setup.revision });
                                    }
                                }}
                            >
                                Set attendance and lock
                            </button>
                            <button type="button" className={`button ${common.dangerButton}`} onClick={deleteSetup}>
                                Delete setup
                            </button>
                        </>
                    )
                )}
            </div>
            {((editable && setup.discordChannel) || postWarning) && (
                <div className={common.toolbar}>
                    {editable &&
                        setup.discordChannel &&
                        (setup.discordPostId ? (
                            <>
                                <button
                                    className="button"
                                    type="button"
                                    disabled={loading || !botReady}
                                    onClick={() => post("update")}
                                >
                                    Update Post
                                </button>
                                <button
                                    className={`button ${common.dangerButton}`}
                                    type="button"
                                    onClick={() => post("delete")}
                                >
                                    Delete Post
                                </button>
                            </>
                        ) : (
                            <button
                                className="button"
                                type="button"
                                disabled={loading || !botReady}
                                onClick={() => {
                                    const channelName = setup.discordChannel
                                        ? (channels.get(setup.discordChannel) ?? setup.discordChannel)
                                        : "?";
                                    if (confirm(`Create discord post in ${channelName}}?`)) {
                                        post("create");
                                    }
                                }}
                            >
                                Post setup
                            </button>
                        ))}
                    {editable && setup.discordChannel && !loading && !channels.has(setup.discordChannel) && (
                        <span>The selected channel is unavailable.</span>
                    )}
                    {postWarning && (
                        <span className={styles.postWarning} role="status">
                            <span aria-hidden="true">⚠︎</span> {postWarning}
                        </span>
                    )}
                </div>
            )}
        </>
    );
}
