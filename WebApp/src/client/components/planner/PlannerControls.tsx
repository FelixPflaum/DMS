import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { getSpec, ROLE_ORDER } from "@/shared/planner";
import { roleLabels } from "./formatting";
import type { CharacterRole, CharacterSpec } from "@/shared/wow";
import common from "@/client/styles/planner/planner.module.css";

export function ClassIcon({ name }: { name: string }): JSX.Element {
    return (
        <img className={common.classIcon} src={`/img/classicons/class_${name.toLowerCase()}.jpg`} alt={name} title={name} />
    );
}

export function RoleIcon({ role }: { role: CharacterRole }): JSX.Element {
    const label = roleLabels[role];
    return <img className={common.roleIcon} src={`/img/roleicons/role_${role}.png`} alt={label} title={label} />;
}

export function SpecIcon({ spec: { specId, name } }: { spec: CharacterSpec }): JSX.Element {
    return <img src={`/img/specicons/spec_${specId}.jpg`} alt={name} title={name} />;
}

export function CharacterLabel({
    name,
    specId,
    offspecs = [],
    owner,
}: {
    name: ReactNode;
    specId: number;
    offspecs?: number[];
    owner?: string | null;
}): JSX.Element {
    const spec = getSpec(specId);
    return (
        <span className={common.character}>
            <SpecIcon spec={spec} />
            <span className={`${common.characterName} classId${spec.class}`}>{name}</span>
            {offspecs.length > 0 && (
                <>
                    (
                    {offspecs.map((id) => (
                        <SpecIcon key={id} spec={getSpec(id)} />
                    ))}
                    )
                </>
            )}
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
            onClick={(event) => {
                if (event.target !== event.currentTarget) return;
                // Backdrop clicks and clicks on the dialog's padding both target the dialog.
                const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
                const { clientX, clientY } = event;
                if (clientX < left || clientX >= right || clientY < top || clientY >= bottom) close();
            }}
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

export function RoleCounts({ counts, showTotal }: { counts: Map<CharacterRole, number>; showTotal?: string }): JSX.Element {
    let total = 0;
    if (showTotal) {
        for (const c of counts.values()) total += c;
    }
    return (
        <div className={common.roleCount}>
            {showTotal && (
                <strong>
                    {showTotal}: {total}
                </strong>
            )}
            {ROLE_ORDER.map((role) => (
                <span className={common.roleCountIcon} key={role}>
                    <RoleIcon role={role} /> {counts.get(role) ?? 0}
                </span>
            ))}
        </div>
    );
}
