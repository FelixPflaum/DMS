import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { PlannerRequests, PlannerResult, RaidPlayer, RaidRole } from "@/shared/planner";
import { classIcons } from "@/shared/planner";
import type { ClassId } from "@/shared/wow";
import { classData } from "@/shared/wow";
import common from "@/client/styles/planner/planner.module.css";

export type PlannerResponse = PlannerResult;
export type PlannerActions = {
    canManage: boolean;
    busy: boolean;
    mutate: <Path extends keyof PlannerRequests>(
        path: Path,
        body: PlannerRequests[Path],
        onError?: (message: string) => void
    ) => Promise<PlannerResponse | undefined>;
};

export const roleLabels: Record<RaidRole, string> = { tank: "Tank", dps: "DPS", heal: "Heal" };
const roleIcons: Record<RaidRole, string> = { tank: "🛡", dps: "⚔", heal: "✚" };

export function shortenName(fullName: string): string {
    if (fullName.length < 6) return fullName;
    return fullName.split(" ")[0];
}

export function mainName(player: RaidPlayer): string {
    return player.characters.find((character) => character.main)!.name;
}

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });

export function formatDayHeader(date: string): string {
    const weekday = weekdayFormat.format(new Date(date)).replace(/\.$/, "");
    const [year, month, day] = date.split("-");
    return `${weekday}. ${day}.${month}.${year.slice(-2)}`;
}

export function localDay(): string {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

export function RoleIcons({ roles }: { roles: RaidRole[] }): JSX.Element {
    const [main, ...offspecs] = roles;
    function icon(role: RaidRole): JSX.Element {
        const label = role === main ? roleLabels[role] : `${roleLabels[role]} (offspec)`;
        return (
            <span key={role} role="img" className={common[role]} aria-label={label} title={label}>
                {roleIcons[role]}
            </span>
        );
    }
    return (
        <span className={common.roleIcons}>
            {main && icon(main)}
            {offspecs.length > 0 && (
                <span className={common.roleIcons}>
                    {"("}
                    {offspecs.map(icon)}
                    {")"}
                </span>
            )}
        </span>
    );
}

export function CharacterLabel({
    name,
    classId,
    roles,
    owner,
    multipleRoles,
}: {
    name: string;
    classId: ClassId;
    roles?: RaidRole[];
    owner?: string | null;
    multipleRoles?: boolean;
}): JSX.Element {
    const className = classData[classId].name;
    return (
        <span className={common.character}>
            {classIcons.has(classId) ? (
                <img src={`/img/classicons/class_${className.toLowerCase()}.jpg`} alt={className} title={className} />
            ) : (
                <span className={`${common.classFallback} classId${classId}`} title={className} aria-label={className}>
                    {className
                        .split(" ")
                        .map((word) => word[0])
                        .join("")}
                </span>
            )}
            <span className={`${common.characterName} classId${classId}`}>{name}</span>
            {roles && <RoleIcons roles={roles} />}
            {multipleRoles && <strong aria-label="Multiple roles">*</strong>}
            {owner && (
                <small className={common.altBadge} title="" data-main={owner} aria-label={`Alt of ${owner}`}>
                    Alt
                </small>
            )}
        </span>
    );
}

export function PlannerDialog({
    title,
    children,
    close,
}: {
    title: string;
    children: ReactNode;
    close: () => void;
}): JSX.Element {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        ref.current?.showModal();
    }, []);
    return (
        <dialog
            ref={ref}
            className={common.dialog}
            aria-label={title}
            onCancel={(event) => {
                event.preventDefault();
                close();
            }}
        >
            <h2>{title}</h2>
            {children}
        </dialog>
    );
}
