import { config } from "../../../config";
import { useState } from "react";
import { MAX_GROUPS } from "@/shared/planner";
import type { PlannerActions } from "../usePlannerMutations";
import { PlannerDialog } from "../PlannerControls";
import { localDay } from "../formatting";
import common from "@/client/styles/planner/planner.module.css";

import type { SetupDetails } from "./types";
import { groupOptions, SetupFields } from "./SetupFields";

export default function NewSetupDialog({
    defaultSetupTime,
    channels,
    busy,
    mutate,
    close,
    open,
}: Pick<PlannerActions, "busy" | "mutate"> & {
    defaultSetupTime: string;
    channels: Map<string, string>;
    close: () => void;
    open: (id: number) => void;
}): JSX.Element {
    const [values, setValues] = useState<SetupDetails>(() => ({
        title: "",
        day: localDay(),
        time: defaultSetupTime,
        discordChannel: null,
    }));
    const [error, setError] = useState("");
    const groups = config.wowheadBranch === "forever" ? 4 : config.wowheadBranch === "classic" ? MAX_GROUPS : 5;
    return (
        <PlannerDialog
            title="New setup"
            close={() => {
                if (!busy) close();
            }}
        >
            <form
                className={common.formFields}
                onSubmit={async (event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    setError("");
                    const result = await mutate(
                        "/setup/save",
                        {
                            id: null,
                            revision: 0,
                            ...values,
                            groupCount: Number(fields.get("groups")),
                            createAttendanceDay: fields.has("attendance"),
                            slots: [],
                        },
                        setError
                    );
                    if (result?.changes.setup) open(result.changes.setup.id);
                }}
            >
                <div className={common.fieldGrid}>
                    <SetupFields channels={channels} values={values} change={setValues} disabled={busy}>
                        <label>
                            Groups{" "}
                            <select name="groups" defaultValue={groups} disabled={busy}>
                                {groupOptions}
                            </select>
                        </label>
                    </SetupFields>
                </div>
                <label>
                    <input type="checkbox" name="attendance" defaultChecked disabled={busy} /> Create attendance day
                </label>
                {error && (
                    <p role="alert" className={common.warning}>
                        {error}
                    </p>
                )}
                <div className={common.actions}>
                    <button className="button" type="submit" disabled={busy}>
                        Create
                    </button>
                    <button className="button" type="button" disabled={busy} onClick={close}>
                        Cancel
                    </button>
                </div>
            </form>
        </PlannerDialog>
    );
}
