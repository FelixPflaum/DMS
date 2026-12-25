import { useRef, useState } from "react";
import type { RaidSetup } from "@/shared/planner";
import { PlannerDialog } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";

import { setupSheetText } from "../../../data/planner";

export default function ExportSetupDialog({ setup, close }: { setup: RaidSetup; close: () => void }): JSX.Element {
    const area = useRef<HTMLTextAreaElement>(null);
    const [status, setStatus] = useState("");
    const text = setupSheetText(setup);

    async function copy() {
        try {
            await navigator.clipboard.writeText(text);
            setStatus("Copied to clipboard.");
        } catch {
            area.current?.select();
            setStatus("Could not access the clipboard. Copy the selected text manually.");
        }
    }

    return (
        <PlannerDialog title="Export setup" close={close}>
            <div className={common.formFields}>
                <textarea
                    ref={area}
                    aria-label="Setup for Google Sheets"
                    readOnly
                    wrap="off"
                    rows={7}
                    value={text}
                    onFocus={(event) => event.currentTarget.select()}
                />
                <div className={common.actions}>
                    <button className="button" type="button" onClick={copy}>
                        Copy to clipboard
                    </button>
                    <button className="button" type="button" onClick={close}>
                        Close
                    </button>
                </div>
                {status && <span role="status">{status}</span>}
            </div>
        </PlannerDialog>
    );
}
