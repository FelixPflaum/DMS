import { useRef, useState } from "react";
import type { RaidSetup } from "@/shared/planner";
import { PlannerDialog } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";

import { setupExportText, type ExportFormat } from "./setupExport";

export default function ExportSetupDialog({ setup, close }: { setup: RaidSetup; close: () => void }): JSX.Element {
    const area = useRef<HTMLTextAreaElement>(null);
    const [status, setStatus] = useState("");
    const [format, setFormat] = useState<ExportFormat>("sheet");
    const [includeBench, setIncludeBench] = useState(false);
    const text = setupExportText(setup, format, includeBench);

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
                <label>
                    Export format{" "}
                    <select
                        value={format}
                        onChange={(event) => {
                            setFormat(event.currentTarget.value as ExportFormat);
                            setStatus("");
                        }}
                    >
                        <option value="sheet">Google Sheets</option>
                        <option value="comma">Comma-separated names</option>
                        <option value="lines">One name per line</option>
                    </select>
                </label>
                <label>
                    <input
                        type="checkbox"
                        checked={includeBench}
                        onChange={(event) => {
                            setIncludeBench(event.currentTarget.checked);
                            setStatus("");
                        }}
                    />{" "}
                    Include bench
                </label>
                <textarea
                    ref={area}
                    aria-label="Setup export"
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
