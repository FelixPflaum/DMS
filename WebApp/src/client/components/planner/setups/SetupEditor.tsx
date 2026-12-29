import { useState } from "react";
import { BENCH_START, specRole, type DiscordPostAction } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { EditorProps, HeaderDraft } from "./types";
import SetupLogDialog from "./SetupLogDialog";
import SetupToolbar from "./SetupToolbar";
import SetupHeader from "./SetupHeader";
import SetupGroups from "./SetupGroups";
import ExportSetupDialog from "./ExportSetupDialog";
import FillSetupDialog from "./FillSetupDialog";
import { RoleCounts } from "../PlannerControls";
import type { CharacterRole } from "@/shared/wow";

export default function SetupEditor({
    channelWarning,
    setup,
    setups,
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
    const [dialog, setDialog] = useState<"log" | "export" | "fill">();
    const closeDialog = () => setDialog(undefined);

    function post(action: DiscordPostAction, confirmation = "Delete this setup’s Discord post?") {
        if (!canManage || busy) return;
        if (action === "delete" && !confirm(confirmation)) return;
        return mutate("/setup/post", { id: setup.id, revision: setup.revision, action });
    }

    const counts = new Map<CharacterRole, number>();
    for (const slot of setup.slots) {
        if (slot.position >= BENCH_START) continue;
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
                    onLog={() => setDialog("log")}
                    onExport={() => setDialog("export")}
                    onFill={() => setDialog("fill")}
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
            {canManage && dialog === "log" && <SetupLogDialog key={setup.id} setup={setup} close={closeDialog} />}
            {dialog === "export" && <ExportSetupDialog setup={setup} close={closeDialog} />}
            {canManage && !setup.locked && dialog === "fill" && (
                <FillSetupDialog setup={setup} setups={setups} busy={busy} mutate={mutate} close={closeDialog} />
            )}
        </section>
    );
}
