import { useEffect, useRef, useState } from "react";
import { AccPermissions } from "@/shared/permissions";
import { usePlanner } from "../components/planner/usePlanner";
import type { ApiPlayerListRes } from "@/shared/types";
import { useAuthContext } from "../AuthProvider";
import { apiGet, apiPost } from "../serverApi";
import Roster from "../components/planner/Roster";
import Attendance from "../components/planner/Attendance";
import RaidSetups from "../components/planner/RaidSetups";
import type { PlannerResponse } from "../components/planner/PlannerControls";
import { mainName } from "../components/planner/PlannerControls";
import styles from "../styles/pagePlanner.module.css";

const sections = ["Raid setups", "Roster", "Attendance"] as const;
const baseUrl = "/api/planner";

export default function RaidPlannerPage(): JSX.Element {
    const { hasPermission } = useAuthContext();
    const canView = hasPermission(AccPermissions.PLANNER_VIEW);
    const canManage = hasPermission(AccPermissions.PLANNER_MANAGE);
    const canSuggest = canView && canManage && hasPermission(AccPermissions.DATA_VIEW);
    const admin = hasPermission(AccPermissions.ADMIN);
    const [section, setSection] = useState<(typeof sections)[number]>("Raid setups");
    const { data, status, receive } = usePlanner(canView);
    const [suggestions, setSuggestions] = useState<ApiPlayerListRes["list"]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const inFlight = useRef(false);

    useEffect(() => {
        if (!canSuggest) return;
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
    }, [canSuggest]);

    async function mutate(
        path: string,
        body: object,
        onError: (message: string) => void = setError
    ): Promise<PlannerResponse | undefined> {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const response = await apiPost<PlannerResponse>(baseUrl + path, body);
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
    }

    if (!canView) return <p>You do not have permission to view the raid planner.</p>;
    const players = data ? [...data.players].sort((a, b) => mainName(a).localeCompare(mainName(b))) : [];
    const actions = { canManage, busy, error, mutate };

    return (
        <div className={styles.page}>
            <h1 className="pageHeading">Raid Planner</h1>
            <nav aria-label="Raid planner sections" className={styles.tabs}>
                {sections.map((name) => (
                    <button
                        className="button"
                        type="button"
                        key={name}
                        disabled={busy || !data}
                        aria-current={section === name ? "page" : undefined}
                        onClick={() => {
                            setSection(name);
                            setError("");
                            setNotice("");
                        }}
                    >
                        {name}
                    </button>
                ))}
            </nav>
            {error && (
                <p role="alert" className={styles.error}>
                    {error}
                </p>
            )}
            {notice && <p role="status">{notice}</p>}
            {status && <p role="status">{status}</p>}
            {!data && !error && !status && <p role="status">Loading raid planner…</p>}
            {data && (
                <div hidden={section !== "Raid setups"}>
                    <RaidSetups {...actions} {...data} players={players} admin={admin} />
                </div>
            )}
            {data && section === "Roster" && (
                <Roster {...actions} players={players} suggestions={canSuggest ? suggestions : []} />
            )}
            {data && section === "Attendance" && <Attendance {...actions} {...data} players={players} />}
        </div>
    );
}
