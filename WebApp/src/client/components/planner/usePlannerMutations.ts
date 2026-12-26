import { useCallback, useRef, useState } from "react";
import type { PlannerRequests, PlannerResult, PlannerUpdate } from "@/shared/planner";
import { useToaster } from "../toaster/Toaster";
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
    clearError: () => void;
};

export function usePlannerMutations(receive: React.MutableRefObject<(update: PlannerUpdate) => void>): Mutations {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const { addToast } = useToaster();
    const inFlight = useRef(false);

    const clearError = useCallback(() => setError(""), []);

    const mutate = useCallback<PlannerActions["mutate"]>(
        async (path, body, onError = setError) => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true);
            clearError();
            try {
                const response = await apiPost<PlannerResult>("/api/planner" + path, body);
                if (response.error) {
                    onError(response.error);
                    return;
                }
                receive.current(response);
                if (response.notice) addToast("Raid Planner", response.notice.message, response.notice.type);
                return response;
            } catch {
                onError("Could not save your changes. Reload the planner to check their status.");
            } finally {
                inFlight.current = false;
                setBusy(false);
            }
        },
        [receive, clearError, addToast]
    );

    return { mutate, busy, error, clearError };
}
