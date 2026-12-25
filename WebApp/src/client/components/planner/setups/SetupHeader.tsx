import { useNavigate } from "react-router-dom";
import type { RaidSetup } from "@/shared/planner";
import { formatDayHeader } from "../formatting";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { SetupActions, PostAction, HeaderDraft } from "./types";
import { noChannel, SetupFields } from "./SetupFields";

type Props = SetupActions & {
    channels: Map<string, string>;
    header?: HeaderDraft;
    setHeader: (value: HeaderDraft | undefined) => void;
    post: PostAction;
};

export default function SetupHeader({
    setup,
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
        (setup.locked ||
            setup.title !== header.original.title ||
            setup.day !== header.original.day ||
            setup.time !== header.original.time ||
            setup.discordChannel !== header.original.discordChannel);
    const editable = canManage && !setup.locked;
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
                            let current = setup;
                            if (setup.discordPostId && header.values.discordChannel !== setup.discordChannel) {
                                const result = await post(
                                    "delete",
                                    "Changing the channel will delete the existing Discord post. Continue?"
                                );
                                if (!result?.changes.setup) return;
                                current = result.changes.setup;
                            }
                            const saved = await saveSetup({ ...current, ...header.values });
                            if (saved) setHeader(undefined);
                        }}
                    >
                        <SetupFields
                            inline
                            channels={channels}
                            values={header.values}
                            change={(values) => setHeader({ ...header, values })}
                            disabled={busy || stale}
                        />
                        <button className="button" type="submit" disabled={busy || stale || !header.values.title.trim()}>
                            Save
                        </button>
                        <button className="button" type="button" disabled={busy} onClick={() => setHeader(undefined)}>
                            Cancel
                        </button>
                    </form>
                ) : (
                    <>
                        <h2>{setup.title}</h2>
                        <time dateTime={`${setup.day}T${setup.time}`}>
                            {formatDayHeader(setup.day)} {setup.time}
                        </time>
                        <span>
                            {setup.discordChannel ? (channels.get(setup.discordChannel) ?? setup.discordChannel) : noChannel}
                        </span>
                        {editable && (
                            <button
                                type="button"
                                className={styles.setupIcon}
                                aria-label="Edit title, date, time and Discord channel"
                                title="Edit title, date, time and Discord channel"
                                disabled={busy || stale}
                                onClick={() => {
                                    const { title, day, time, discordChannel } = setup;
                                    const original = { title, day, time, discordChannel };
                                    setHeader({ original, values: original });
                                }}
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
                    {setup.locked
                        ? "This setup was locked."
                        : "The title, date, time or channel changed. Cancel to see the latest values."}
                </div>
            )}
        </>
    );
}
