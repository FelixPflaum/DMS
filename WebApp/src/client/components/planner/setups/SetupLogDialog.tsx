import { useEffect, useState } from "react";
import { getSpec, type RaidSetup } from "@/shared/planner";
import type { SetupEvent, SetupLogEntry, SetupLogPage } from "@/shared/plannerSetupLog";
import { apiGet } from "@/client/serverApi";
import styles from "@/client/styles/planner/setups.module.css";
import { PlannerDialog, SpecIcon } from "../PlannerControls";
import { describeSetupEvent, logPosition, logTimestamp } from "./setupLogFormatting";

function LogSpec({ id }: { id: number }): JSX.Element {
    const spec = getSpec(id);
    return (
        <span className={styles.logSpec}>
            <span aria-hidden="true">
                <SpecIcon spec={spec} />
            </span>
            {spec.name}
        </span>
    );
}

function LogDescription({ event }: { event: SetupEvent }): JSX.Element {
    if (!("name" in event)) return <>{describeSetupEvent(event)}</>;
    const character = <span className={`classId${event.classId}`}>{event.name}</span>;
    switch (event.action) {
        case "added":
            return (
                <>
                    Added {character} to {logPosition(event.position)}.
                </>
            );
        case "removed":
            return (
                <>
                    Removed {character} from {logPosition(event.position)}.
                </>
            );
        case "moved":
            return (
                <>
                    Moved {character} from {logPosition(event.from)} to {logPosition(event.to)}.
                </>
            );
        case "swapped":
            return (
                <>
                    Swapped {character} ({logPosition(event.from)}) and{" "}
                    <span className={`classId${event.otherClassId}`}>{event.other}</span> ({logPosition(event.to)}).
                </>
            );
        case "spec":
            return (
                <>
                    Changed {character}&rsquo;s specialization from <LogSpec id={event.from} /> to <LogSpec id={event.to} />.
                </>
            );
    }
}

export default function SetupLogDialog({ setup, close }: { setup: RaidSetup; close: () => void }): JSX.Element {
    const [entries, setEntries] = useState<SetupLogEntry[]>([]);
    const [request, setRequest] = useState<{ before?: number }>({});
    const [status, setStatus] = useState<"loading" | "more" | "done" | "error">("loading");

    useEffect(() => {
        let active = true;
        const query = request.before ? "?before=" + request.before : "";
        apiGet<SetupLogPage>(`/api/planner/setup/${setup.id}/log${query}`)
            .then((page) => {
                if (!active) return;
                if (page.error) return setStatus("error");
                setEntries((current) => current.concat(page.entries));
                setStatus(page.hasMore ? "more" : "done");
            })
            .catch(() => {
                if (active) setStatus("error");
            });
        return () => {
            active = false;
        };
    }, [setup.id, request]);

    function loadMore() {
        setStatus("loading");
        setRequest({ before: entries.at(-1)?.id });
    }

    return (
        <PlannerDialog title={`Setup log — ${setup.title}`} close={close}>
            <div
                className={styles.setupLog}
                tabIndex={0}
                role="region"
                aria-label="Setup changes, newest first"
                onScroll={({ currentTarget: area }) => {
                    if (status === "more" && area.scrollHeight - area.scrollTop - area.clientHeight < 100) loadMore();
                }}
            >
                {entries.map(({ id, timestamp, userName, event }) => (
                    <div className={styles.logEntry} key={id}>
                        <time dateTime={new Date(timestamp).toISOString()}>{logTimestamp(timestamp)}</time>
                        <strong>{userName}</strong>
                        <span>
                            <LogDescription event={event} />
                        </span>
                    </div>
                ))}
                {status === "loading" && <p role="status">Loading changes…</p>}
                {status === "done" && !entries.length && <p>No changes recorded yet.</p>}
                {status === "error" && <p role="alert">Could not load the setup log.</p>}
                {(status === "error" || status === "more") && (
                    <button className="button" type="button" onClick={loadMore}>
                        {status === "error" ? "Retry" : "Load older changes"}
                    </button>
                )}
            </div>
            <button className="button" type="button" onClick={close}>
                Close
            </button>
        </PlannerDialog>
    );
}
