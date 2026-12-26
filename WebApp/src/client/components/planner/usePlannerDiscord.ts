import { useEffect, useState } from "react";
import type { PlannerChannelsResponse, PlannerRolesResponse, PlannerMembersResponse } from "@/shared/planner";
import { apiGet } from "../../serverApi";

type Responses = {
    channels: PlannerChannelsResponse;
    roles: PlannerRolesResponse;
    members: PlannerMembersResponse;
};

export type DiscordList<K extends keyof Responses> = {
    data?: Responses[K];
    loading: boolean;
    error: string;
    reload: () => void;
};

export function usePlannerDiscord<K extends keyof Responses>(kind: K, revision: number, enabled = true): DiscordList<K> {
    const [data, setData] = useState<Responses[K]>();
    const [refresh, setRefresh] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!enabled) return;
        let active = true;
        setLoading(true);
        setError("");
        apiGet<Responses[K]>("/api/planner/" + kind)
            .then((response) => {
                if (!active) return;
                if (response.error) setError(response.error);
                else setData(response);
            })
            .catch(() => {
                if (active) setError(`Could not load Discord ${kind}.`);
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [kind, revision, refresh, enabled]);

    return { data, loading, error, reload: () => setRefresh((value) => value + 1) };
}
