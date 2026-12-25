import { useNavigate } from "react-router-dom";
import type { RaidSetup } from "@/shared/planner";
import { MAX_SETUP_TITLE_LENGTH } from "@/shared/planner";
import type { PlannerActions } from "../PlannerControls";
import { formatDayHeader } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { EditorProps, PostAction, HeaderDraft } from "./types";
import { noChannel, ChannelSelect } from "./SetupFields";

type Props = PlannerActions &
    Pick<EditorProps, "selected" | "channels"> & {
        header?: HeaderDraft;
        setHeader: (value: HeaderDraft | undefined) => void;
        post: PostAction;
    };

export default function SetupHeader({
    selected,
    channels,
    header,
    setHeader,
    post,
    canManage,
    busy,
    mutate,
}: Props): JSX.Element {
    const navigate = useNavigate();
    const stale =
        !!header &&
        (selected.locked ||
            selected.title !== header.original.title ||
            selected.day !== header.original.day ||
            selected.time !== header.original.time ||
            selected.discordChannel !== header.original.discordChannel);
    const editable = canManage && !selected.locked;
    function saveSetup({ id, revision, title, day, time, discordChannel, groupCount, slots }: RaidSetup) {
        return mutate("/setup/save", {
            id,
            revision,
            title,
            day,
            time,
            discordChannel,
            groupCount,
            createAttendanceDay: false,
            slots: slots.map(({ position, characterId, specId }) => ({ position, characterId, specId })),
        });
    }

    return (
        <>
            <div className={`${common.toolbar} ${styles.setupHeader}`}>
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
                        className={common.actions}
                        onSubmit={async (event) => {
                            event.preventDefault();
                            if (!editable || stale || busy) return;
                            let setup = selected;
                            if (selected.discordPostId && header.discordChannel !== selected.discordChannel) {
                                const result = await post(
                                    "delete",
                                    "Changing the channel will delete the existing Discord post. Continue?"
                                );
                                if (!result?.changes.setup) return;
                                setup = result.changes.setup;
                            }
                            const saved = await saveSetup({
                                ...setup,
                                title: header.title,
                                day: header.day,
                                time: header.time,
                                discordChannel: header.discordChannel,
                            });
                            if (saved) setHeader(undefined);
                        }}
                    >
                        <input
                            aria-label="Title"
                            required
                            maxLength={MAX_SETUP_TITLE_LENGTH}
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
                        <input
                            aria-label="Time"
                            type="time"
                            required
                            disabled={busy || stale}
                            value={header.time}
                            onChange={(event) => setHeader({ ...header, time: event.target.value })}
                        />
                        <ChannelSelect
                            channels={channels}
                            value={header.discordChannel}
                            change={(discordChannel) => setHeader({ ...header, discordChannel })}
                            disabled={busy || stale}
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
                        <time dateTime={`${selected.day}T${selected.time}`}>
                            {formatDayHeader(selected.day)} {selected.time}
                        </time>
                        <span>
                            {selected.discordChannel
                                ? (channels.get(selected.discordChannel) ?? selected.discordChannel)
                                : noChannel}
                        </span>
                        {editable && (
                            <button
                                type="button"
                                className={styles.setupIcon}
                                aria-label="Edit title, date, time and Discord channel"
                                title="Edit title, date, time and Discord channel"
                                disabled={busy || stale}
                                onClick={() =>
                                    setHeader({
                                        title: selected.title,
                                        day: selected.day,
                                        time: selected.time,
                                        discordChannel: selected.discordChannel,
                                        original: selected,
                                    })
                                }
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
                <div role="alert" className={common.warning}>
                    {selected.locked
                        ? "This setup was locked."
                        : "The title, date, time or channel changed. Cancel to see the latest values."}
                </div>
            )}
        </>
    );
}
