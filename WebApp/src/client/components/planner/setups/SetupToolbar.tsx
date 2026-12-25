import { useNavigate } from "react-router-dom";
import { GROUP_SIZE, BENCH_START } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { EditorProps, PostAction } from "./types";
import { groupOptions } from "./SetupFields";
import { discordWarning } from "./setupWarnings";

type Props = Omit<EditorProps, "players" | "attendance" | "channelWarning"> & { onExport: () => void; post: PostAction };

export default function SetupToolbar({
    selected,
    channels,
    canManage,
    admin,
    mutate,
    loading,
    botReady,
    onExport,
    post,
}: Props): JSX.Element {
    const navigate = useNavigate();
    const editable = canManage && !selected.locked;
    const slots = selected.slots;
    const postWarning = discordWarning(selected, true);

    async function changeGroupCount(groupCount: number): Promise<void> {
        const removed = slots.filter((slot) => slot.position >= groupCount * GROUP_SIZE && slot.position < BENCH_START);
        if (removed.length && !confirm("Remove characters from the groups being removed?")) return;
        await mutate("/setup/groups", {
            id: selected.id,
            previousGroupCount: selected.groupCount,
            groupCount,
            removed: removed.map(({ position, characterId, specId }) => ({
                position,
                characterId,
                specId,
            })),
        });
    }

    async function deleteSetup(): Promise<void> {
        const prompt = `Delete the setup “${selected.title}” on ${selected.day} at ${selected.time}${selected.discordPostId ? " and its Discord post" : ""}? An empty attendance day will also be removed if no other setup uses it.`;
        let revision = selected.revision;
        if (selected.discordPostId) {
            const deleted = await post("delete", prompt);
            if (!deleted?.changes.setup) return;
            revision = deleted.changes.setup.revision;
        } else if (!confirm(prompt)) return;
        const result = await mutate("/setup/delete", { id: selected.id, revision });
        if (result) navigate("/raid-planner/setups", { replace: true });
    }
    return (
        <>
            <div className={common.toolbar}>
                {editable && (
                    <label>
                        Groups{" "}
                        <select
                            value={selected.groupCount}
                            onChange={(event) => changeGroupCount(Number(event.target.value))}
                        >
                            {groupOptions}
                        </select>
                    </label>
                )}
                <button className="button" type="button" onClick={onExport}>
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
                            <button type="button" className={`button ${common.dangerButton}`} onClick={deleteSetup}>
                                Delete setup
                            </button>
                        </>
                    )
                )}
            </div>
            {((editable && selected.discordChannel) || postWarning) && (
                <div className={common.toolbar}>
                    {editable &&
                        selected.discordChannel &&
                        (selected.discordPostId ? (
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
                                onClick={() => post("create")}
                            >
                                Post setup
                            </button>
                        ))}
                    {editable && selected.discordChannel && !loading && !channels.has(selected.discordChannel) && (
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
