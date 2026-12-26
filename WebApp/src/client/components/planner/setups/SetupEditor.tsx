import { useState } from "react";
import { specRole, type DiscordPostAction } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { EditorProps, HeaderDraft } from "./types";
import SetupLogDialog from "./SetupLogDialog";
import SetupToolbar from "./SetupToolbar";
import SetupHeader from "./SetupHeader";
import SetupGroups from "./SetupGroups";
import ExportSetupDialog from "./ExportSetupDialog";
import { RoleCounts } from "../PlannerControls";
import type { CharacterRole } from "@/shared/wow";

export default function SetupEditor({
    channelWarning,
    setup,
    channels,
    admin,
    players,
    charactersById,
    attendance,
    canManage,
    busy,
    mutate,
    loading,
    botReady,
}: EditorProps): JSX.Element {
    const [header, setHeader] = useState<HeaderDraft>();
    const [logOpen, setLogOpen] = useState(false);
    const [exporting, setExporting] = useState(false);
    function post(action: DiscordPostAction, confirmation = "Delete this setup’s Discord post?") {
        if (!canManage || busy) return;
        if (action === "delete" && !confirm(confirmation)) return;
        return mutate("/setup/post", { id: setup.id, revision: setup.revision, action });
    }

    const counts = new Map<CharacterRole, number>();
    for (const slot of setup.slots) {
        const role = specRole(slot.specId);
        counts.set(role, (counts.get(role) ?? 0) + 1);
    }

    const actions = { setup, canManage, busy, mutate };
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
                    onLog={() => setLogOpen(true)}
                    onExport={() => setExporting(true)}
                />
                <div className={styles.setupOverview + " " + common.toolbar}>
                    <RoleCounts counts={counts} showTotal="In setup" />
                </div>
                <SetupGroups
                    {...actions}
                    players={players}
                    charactersById={charactersById}
                    attendance={attendance}
                    editingHeader={!!header}
                />
            </fieldset>
            {canManage && logOpen && <SetupLogDialog key={setup.id} setup={setup} close={() => setLogOpen(false)} />}
            {exporting && <ExportSetupDialog setup={setup} close={() => setExporting(false)} />}
        </section>
    );
}
