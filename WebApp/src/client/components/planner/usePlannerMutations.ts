import { useCallback, useRef, useState } from "react";
import type { PlannerRequests, PlannerResult, PlannerUpdate } from "@/shared/planner";
import { apiPost } from "../../serverApi";

export type PlannerActions = {
    canManage: boolean;
    busy: boolean;
    mutate: <Path extends keyof PlannerRequests>(
        path: Path,
        body: PlannerRequests[Path],
        onError?: (message: string) => void
    ) => Promise<PlannerResult | undefined>;
};

type Mutations = Pick<PlannerActions, "busy" | "mutate"> & {
    error: string;
    notice: string;
    clearMessages: () => void;
};

export function usePlannerMutations(receive: React.MutableRefObject<(update: PlannerUpdate) => void>): Mutations {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const inFlight = useRef(false);

    const clearMessages = useCallback(() => {
        setError("");
        setNotice("");
    }, []);

    const mutate = useCallback<PlannerActions["mutate"]>(
        async (path, body, onError = setError) => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true);
            clearMessages();
            try {
                const response = await apiPost<PlannerResult>("/api/planner" + path, body);
                if (response.error) {
                    onError(response.error);
                    return;
                }
                receive.current(response);
                setNotice(response.notice ?? "");
                return response;
            } catch {
                onError("Could not save your changes. Reload the planner to check their status.");
            } finally {
                inFlight.current = false;
                setBusy(false);
            }
        },
        [receive, clearMessages]
    );

    return { mutate, busy, error, notice, clearMessages };
}
