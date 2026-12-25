import { useEffect, useRef, useState } from "react";
import type { PlannerData, PlannerUpdate } from "@/shared/planner";
import type { LivePlanner } from "../../data/planner";
import { applyPlannerUpdate, indexPlanner } from "../../data/planner";
import { apiGet } from "../../serverApi";
import { usePlannerMutations } from "./usePlannerMutations";

export function usePlanner(
    enabled: boolean
): ReturnType<typeof usePlannerMutations> & { data?: LivePlanner; status: string } {
    const [data, setData] = useState<LivePlanner>();
    const [status, setStatus] = useState("");
    const receive = useRef<(update: PlannerUpdate) => void>(() => {});
    const mutations = usePlannerMutations(receive);
    useEffect(() => {
        if (!enabled) return;
        let current: LivePlanner | undefined;
        let active = true;
        let loading = false;
        let latest = 0;
        let retry: number | undefined;
        let reconnect: number | undefined;
        let stream: EventSource;
        function stop() {
            active = false;
            stream.close();
            window.clearTimeout(retry);
            window.clearTimeout(reconnect);
            receive.current = () => {};
        }
        function revoke() {
            stop();
            setData(undefined);
            setStatus("Planner access ended. Reload to check your session.");
        }
        async function synchronize() {
            if (loading || !active) return;
            loading = true;
            window.clearTimeout(retry);
            try {
                const snapshot = await apiGet<PlannerData>("/api/planner");
                if (!active) return;
                if (snapshot.error) throw new Error(snapshot.error);
                if (!current || snapshot.revision >= current.revision) {
                    current = indexPlanner(snapshot);
                    setData(current);
                }
                setStatus(stream.readyState === EventSource.OPEN ? "" : "Connecting to live updates…");
            } catch {
                if (!active) return;
                setStatus("Unable to synchronize the planner. Retrying…");
                retry = window.setTimeout(synchronize, 5000);
                return;
            } finally {
                loading = false;
            }
            if (current.revision < latest) synchronize();
        }
        receive.current = (update) => {
            latest = Math.max(latest, update.revision);
            const next = current && applyPlannerUpdate(current, update);
            if (!next) {
                synchronize();
                return;
            }
            current = next;
            setData(next);
        };
        function connect() {
            stream = new EventSource("/api/planner/events");
            stream.onmessage = (event) => receive.current(JSON.parse(event.data));
            stream.addEventListener("ready", (event) => {
                latest = Math.max(latest, Number(event.data));
                if (!current || current.revision < latest) synchronize();
                else setStatus("");
            });
            stream.addEventListener("revoked", revoke);
            stream.onerror = () => {
                if (!active) return;
                setStatus("Live updates disconnected. Reconnecting…");
                if (stream.readyState === EventSource.CLOSED) reconnect = window.setTimeout(connect, 5000);
            };
        }
        connect();
        synchronize();
        return stop;
    }, [enabled]);
    return { data, status, ...mutations };
}
