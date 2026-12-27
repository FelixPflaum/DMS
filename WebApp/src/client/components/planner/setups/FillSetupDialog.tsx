import { useState } from "react";
import type { RaidSetup } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";
import { PlannerDialog } from "../PlannerControls";
import SetupListItem from "./SetupListItem";
import type { EditorProps } from "./types";

type Props = Pick<EditorProps, "setup" | "setups" | "busy" | "mutate"> & { close: () => void };

export default function FillSetupDialog({ setup, setups, busy, mutate, close }: Props): JSX.Element {
    const [error, setError] = useState("");
    const sources = setups.filter((source) => source.id !== setup.id && source.slots.length);

    async function fill(source: RaidSetup): Promise<void> {
        if (
            setup.slots.length &&
            !confirm(`Overwrite all current slots and the bench with “${source.title}” from ${source.day}?`)
        )
            return;
        setError("");
        const result = await mutate(
            "/setup/fill",
            { id: setup.id, revision: setup.revision, sourceId: source.id, sourceRevision: source.revision },
            setError
        );
        if (result) close();
    }

    return (
        <PlannerDialog title="Fill slots from setup" close={() => !busy && close()}>
            {sources.length ? (
                <>
                    <p>Select a setup to copy its groups and bench. Extra groups will be added if needed.</p>
                    <ul className={styles.setupList}>
                        {sources.map((source) => (
                            <SetupListItem key={source.id} setup={source} busy={busy} select={() => fill(source)} />
                        ))}
                    </ul>
                </>
            ) : (
                <p>No other setups have players to copy.</p>
            )}
            {error && (
                <p role="alert" className={common.warning}>
                    {error}
                </p>
            )}
            <div className={common.actions}>
                <button className="button" type="button" disabled={busy} onClick={close}>
                    Cancel
                </button>
            </div>
        </PlannerDialog>
    );
}
