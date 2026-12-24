import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { PlannerData, PlannerResult, RaidPlayer, RaidRole } from "@/shared/planner";
import type { ClassId } from "@/shared/wow";
import { classData } from "@/shared/wow";
import styles from "../../styles/pagePlanner.module.css";

export type PlannerResponse = PlannerData & PlannerResult;
export type PlannerActions = {
    canManage: boolean;
    busy: boolean;
    error: string;
    mutate: (path: string, body: object) => Promise<PlannerResponse | undefined>;
};

export const roleLabels: Record<RaidRole, string> = { tank: "Tank", dps: "DPS", heal: "Heal" };
const roleIcons: Record<RaidRole, string> = { tank: "🛡", dps: "⚔", heal: "✚" };
const classIcons = new Set([1, 2, 3, 4, 5, 7, 8, 9, 11]);

export function mainName(player: RaidPlayer): string {
    return player.characters.find((character) => character.main)!.name;
}

export function localDay(): string {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

export function RoleIcons({ roles }: { roles: RaidRole[] }): JSX.Element {
    return (
        <span className={styles.roleIcons}>
            {roles.map((role) => (
                <span key={role} role="img" className={styles[role]} aria-label={roleLabels[role]} title={roleLabels[role]}>
                    {roleIcons[role]}
                </span>
            ))}
        </span>
    );
}

export function CharacterLabel({
    name,
    classId,
    roles,
    owner,
}: {
    name: string;
    classId: ClassId;
    roles?: RaidRole[];
    owner?: string | null;
}): JSX.Element {
    const className = classData[classId].name;
    return (
        <span className={styles.character}>
            {classIcons.has(classId) ? (
                <img src={`/img/classicons/class_${className.toLowerCase()}.jpg`} alt={className} title={className} />
            ) : (
                <span className={`${styles.classFallback} classId${classId}`} title={className} aria-label={className}>
                    {className
                        .split(" ")
                        .map((word) => word[0])
                        .join("")}
                </span>
            )}
            <span className={`classId${classId}`}>{name}</span>
            {roles && <RoleIcons roles={roles} />}
            {owner && <small>(alt: {owner})</small>}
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
            className={styles.dialog}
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
