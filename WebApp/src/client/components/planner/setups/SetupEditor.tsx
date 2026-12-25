import { useState } from "react";
import type { DiscordPostAction } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { EditorProps, HeaderDraft } from "./types";
import SetupToolbar from "./SetupToolbar";
import SetupHeader from "./SetupHeader";
import SetupGroups from "./SetupGroups";
import ExportSetupDialog from "./ExportSetupDialog";

export default function SetupEditor({
    channelWarning,
    selected,
    channels,
    admin,
    players,
    attendance,
    canManage,
    busy,
    mutate,
    loading,
    botReady,
}: EditorProps): JSX.Element {
    const [header, setHeader] = useState<HeaderDraft>();
    const [exporting, setExporting] = useState(false);
    function post(action: DiscordPostAction, confirmation = "Delete this setup’s Discord post?") {
        if (!canManage || busy) return;
        if (action === "delete" && !confirm(confirmation)) return;
        return mutate("/setup/post", { id: selected.id, revision: selected.revision, action });
    }

    const actions = { selected, canManage, busy, mutate };
    return (
        <section className={styles.setupEditor}>
            <SetupHeader {...actions} channels={channels} header={header} setHeader={setHeader} post={post} />
            {channelWarning}
            <fieldset disabled={busy || !!header} className={common.plainFieldset}>
                <legend className={common.srOnly}>Raid setup</legend>
                <SetupToolbar
                    {...actions}
                    admin={admin}
                    channels={channels}
                    loading={loading}
                    botReady={botReady}
                    post={post}
                    onExport={() => setExporting(true)}
                />
                <SetupGroups {...actions} players={players} attendance={attendance} editingHeader={!!header} />
            </fieldset>
            {exporting && <ExportSetupDialog setup={selected} close={() => setExporting(false)} />}
        </section>
    );
}
