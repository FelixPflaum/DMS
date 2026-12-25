import { mainCharacter } from "@/shared/planner";
import common from "@/client/styles/planner/planner.module.css";
import { useCallback, useMemo, useEffect, useRef, useState } from "react";
import { Navigate, useMatch, useNavigate, useParams } from "react-router-dom";
import { AccPermissions } from "@/shared/permissions";
import { usePlanner } from "../components/planner/usePlanner";
import type { PlannerRequests, PlannerResult } from "@/shared/planner";
import type { ApiPlayerListRes } from "@/shared/types";
import { useAuthContext } from "../AuthProvider";
import { apiGet, apiPost } from "../serverApi";
import { usePlannerMembers } from "../components/planner/usePlannerChannels";
import Roster from "../components/planner/roster/Roster";
import Attendance from "../components/planner/Attendance";
import RaidSetups from "../components/planner/setups/RaidSetups";
import PlannerSettings from "../components/planner/PlannerSettings";

const plannerSections = [
    { path: "setups", name: "Raid setups" },
    { path: "roster", name: "Roster" },
    { path: "attendance", name: "Attendance" },
];
const baseUrl = "/api/planner";

export default function RaidPlannerPage(): JSX.Element {
    const { hasPermission } = useAuthContext();
    const canView = hasPermission(AccPermissions.PLANNER_VIEW);
    const canManage = hasPermission(AccPermissions.PLANNER_MANAGE);
    const canSuggest = canView && canManage && hasPermission(AccPermissions.DATA_VIEW);
    const admin = hasPermission(AccPermissions.ADMIN);
    const sections = admin ? [...plannerSections, { path: "settings", name: "Settings" }] : plannerSections;
    const navigate = useNavigate();
    const path = useParams()["*"]?.replace(/\/+$/, "");
    const editor = useMatch("/raid-planner/setup/:id");
    const setupId = editor ? Number(editor.params.id) : undefined;
    const section = editor ? "setups" : path;
    const { data, status, receive } = usePlanner(canView);
    const directory = usePlannerMembers(canView && canManage);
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

    const mutate = useCallback(
        async <Path extends keyof PlannerRequests>(
            path: Path,
            body: PlannerRequests[Path],
            onError: (message: string) => void = setError
        ): Promise<PlannerResult | undefined> => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true);
            setError("");
            setNotice("");
            try {
                const response = await apiPost<PlannerResult>(baseUrl + path, body);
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
        [receive]
    );

    const roster = data?.players;
    const players = useMemo(
        () => (roster ? [...roster].sort((a, b) => mainCharacter(a).name.localeCompare(mainCharacter(b).name)) : []),
        [roster]
    );

    if (!canView) return <p>You do not have permission to view the raid planner.</p>;
    if (!sections.some((tab) => tab.path === section) || (editor && !/^[1-9]\d*$/.test(editor.params.id ?? "")))
        return <Navigate to="/raid-planner/setups" replace />;
    const actions = { canManage, busy, mutate };

    return (
        <div className={common.page}>
            <header className={common.pageHeader}>
                <h1 className="pageHeading">Raid Planner</h1>
                <nav aria-label="Raid planner sections" className={common.tabs}>
                    {sections.map(({ path, name }) => (
                        <button
                            className="button"
                            type="button"
                            key={name}
                            disabled={busy || !data}
                            aria-current={section === path ? "page" : undefined}
                            onClick={() => {
                                if (section !== path || editor) navigate(`/raid-planner/${path}`);
                                setError("");
                                setNotice("");
                            }}
                        >
                            {name}
                        </button>
                    ))}
                </nav>
            </header>
            {error && (
                <p role="alert" className={common.error}>
                    {error}
                </p>
            )}
            {notice && <p role="status">{notice}</p>}
            {status && <p role="status">{status}</p>}
            {!data && !error && !status && <p role="status">Loading raid planner…</p>}
            {data && section === "setups" && (
                <RaidSetups
                    key={setupId ?? "list"}
                    {...actions}
                    {...data}
                    players={players}
                    admin={admin}
                    selectedId={setupId}
                />
            )}
            {data && section === "roster" && (
                <Roster {...actions} directory={directory} players={players} suggestions={canSuggest ? suggestions : []} />
            )}
            {data && section === "attendance" && (
                <Attendance
                    canManage={canManage}
                    busy={busy}
                    mutate={mutate}
                    days={data.days}
                    attendanceByPlayer={data.attendanceByPlayer}
                    players={players}
                />
            )}
            {data && admin && section === "settings" && (
                <PlannerSettings
                    defaultSetupTime={data.defaultSetupTime}
                    busy={busy}
                    mutate={mutate}
                    revision={data.channelsRevision}
                    rolesRevision={data.rolesRevision}
                />
            )}
        </div>
    );
}
