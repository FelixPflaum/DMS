import { useEffect, useState } from "react";
import type { ApiPlayerListRes } from "@/shared/types";
import { apiGet } from "../../../serverApi";

export function usePlayerSuggestions(enabled: boolean): ApiPlayerListRes["list"] {
    const [suggestions, setSuggestions] = useState<ApiPlayerListRes["list"]>([]);
    useEffect(() => {
        if (!enabled) return;
        let active = true;
        apiGet<ApiPlayerListRes>("/api/players/list")
            .then((response) => {
                if (active && !response.error) {
                    setSuggestions(response.list.sort((a, b) => a.playerName.localeCompare(b.playerName)));
                }
            })
            .catch(() => {
                if (active) setSuggestions([]);
            });
        return () => {
            active = false;
        };
    }, [enabled]);

    return enabled ? suggestions : [];
}
