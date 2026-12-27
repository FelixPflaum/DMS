import { Navigate } from "react-router-dom";
import { channelKey } from "@/shared/planner";
import { usePlannerDiscord } from "../usePlannerDiscord";
import type { PlannerActions } from "../usePlannerMutations";
import common from "@/client/styles/planner/planner.module.css";

import type { LivePlanner } from "../../../data/planner";
import SetupEditor from "./SetupEditor";
import SetupList from "./SetupList";

type Props = PlannerActions &
    Pick<LivePlanner, "attendance" | "players" | "setups" | "channelsRevision" | "defaultSetupTime"> & {
        admin: boolean;
        selectedId?: number;
    };

export default function RaidSetups({
    defaultSetupTime,
    channelsRevision,
    attendance,
    players,
    setups,
    canManage,
    busy,
    mutate,
    admin,
    selectedId,
}: Props): JSX.Element {
    const selected = setups.find((item) => item.id === selectedId);
    const {
        data: destinations,
        error: channelError,
        loading,
        reload,
    } = usePlannerDiscord("channels", channelsRevision, canManage);
    const channels = new Map<string, string>();
    for (const channel of destinations?.channels ?? []) {
        const key = channelKey(channel);
        if (destinations?.allowed.includes(key)) channels.set(key, `${channel.serverName} #${channel.channelName}`);
    }
    const channelWarning = canManage && (channelError || destinations?.botReady === false) && (
        <p className={common.warning}>
            {channelError || "The Discord bot is offline."}{" "}
            <button type="button" className="button" disabled={loading} onClick={reload}>
                Retry
            </button>
        </p>
    );

    if (selectedId && !selected) return <Navigate to="/raid-planner/setups" replace />;

    const charactersById = new Map(
        players.flatMap((player) => player.characters.map((character) => [character.id, character] as const))
    );
    const actions = { busy, mutate, canManage, channelWarning, channels, attendance, charactersById };
    if (!selected) return <SetupList {...actions} setups={setups} defaultSetupTime={defaultSetupTime} />;
    return (
        <SetupEditor
            {...actions}
            setup={selected}
            setups={setups}
            admin={admin}
            players={players}
            loading={loading}
            botReady={!!destinations?.botReady}
        />
    );
}
