import common from "@/client/styles/planner/planner.module.css";
import { Navigate, useMatch, useNavigate, useParams } from "react-router-dom";
import { AccPermissions } from "@/shared/permissions";
import { usePlanner } from "../components/planner/usePlanner";
import { useAuthContext } from "../AuthProvider";
import Roster from "../components/planner/roster/Roster";
import Attendance from "../components/planner/attendance/Attendance";
import RaidSetups from "../components/planner/setups/RaidSetups";
import PlannerSettings from "../components/planner/PlannerSettings";

const plannerSections = [
    { path: "setups", name: "Raid setups" },
    { path: "roster", name: "Roster" },
    { path: "attendance", name: "Attendance" },
];

export default function RaidPlannerPage(): JSX.Element {
    const { hasPermission } = useAuthContext();
    const canView = hasPermission(AccPermissions.PLANNER_VIEW);
    const canManage = hasPermission(AccPermissions.PLANNER_MANAGE);
    const admin = hasPermission(AccPermissions.ADMIN);
    const sections = admin ? [...plannerSections, { path: "settings", name: "Settings" }] : plannerSections;
    const navigate = useNavigate();
    const path = useParams()["*"]?.replace(/\/+$/, "");
    const editor = useMatch("/raid-planner/setup/:id");
    const setupId = editor ? Number(editor.params.id) : undefined;
    const section = editor ? "setups" : path;
    const { data, status, mutate, busy, error, notice, clearMessages } = usePlanner(canView);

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
                                clearMessages();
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
                <RaidSetups key={setupId ?? "list"} {...actions} {...data} admin={admin} selectedId={setupId} />
            )}
            {data && section === "roster" && (
                <Roster {...actions} players={data.players} rolesRevision={data.rolesRevision} />
            )}
            {data && section === "attendance" && (
                <Attendance
                    {...actions}
                    days={data.days}
                    attendanceByPlayer={data.attendanceByPlayer}
                    players={data.players}
                />
            )}
            {data && admin && section === "settings" && (
                <PlannerSettings
                    defaultSetupTime={data.defaultSetupTime}
                    busy={busy}
                    mutate={mutate}
                    channelsRevision={data.channelsRevision}
                    rolesRevision={data.rolesRevision}
                />
            )}
        </div>
    );
}
