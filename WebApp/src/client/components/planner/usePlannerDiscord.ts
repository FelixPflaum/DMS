import { useEffect, useState } from "react";
import type { PlannerChannelsResponse, PlannerRolesResponse, PlannerMembersResponse } from "@/shared/planner";
import { apiGet } from "../../serverApi";

export type DiscordList<T> = {
    data?: T;
    loading: boolean;
    error: string;
    reload: () => void;
};

export function usePlannerChannels(revision: number, enabled = true): DiscordList<PlannerChannelsResponse> {
    return useDiscordList<PlannerChannelsResponse>("channels", revision, enabled);
}

export function usePlannerRoles(revision: number): DiscordList<PlannerRolesResponse> {
    return useDiscordList<PlannerRolesResponse>("roles", revision);
}

export function usePlannerMembers(revision: number, enabled: boolean): DiscordList<PlannerMembersResponse> {
    return useDiscordList<PlannerMembersResponse>("members", revision, enabled);
}

function useDiscordList<T extends PlannerChannelsResponse | PlannerRolesResponse | PlannerMembersResponse>(
    kind: string,
    revision: number,
    enabled = true
): DiscordList<T> {
    const [data, setData] = useState<T>();
    const [refresh, setRefresh] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!enabled) return;
        let active = true;
        setLoading(true);
        setError("");
        apiGet<T>("/api/planner/" + kind)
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
