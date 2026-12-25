import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { PlannerRequests, PlannerResult } from "@/shared/planner";
import { getSpec } from "@/shared/planner";
import { roleLabels } from "./formatting";
import type { CharacterRole, CharacterSpec } from "@/shared/wow";
import common from "@/client/styles/planner/planner.module.css";

export type PlannerActions = {
    canManage: boolean;
    busy: boolean;
    mutate: <Path extends keyof PlannerRequests>(
        path: Path,
        body: PlannerRequests[Path],
        onError?: (message: string) => void
    ) => Promise<PlannerResult | undefined>;
};

export function ClassIcon({ name }: { name: string }): JSX.Element {
    return (
        <img className={common.classIcon} src={`/img/classicons/class_${name.toLowerCase()}.jpg`} alt={name} title={name} />
    );
}

export function RoleIcon({ role }: { role: CharacterRole }): JSX.Element {
    const label = roleLabels[role];
    return (
        <span className={common.roleIcons}>
            <img key={role} src={`/img/roleicons/role_${role}.png`} alt={label} title={label} />
        </span>
    );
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
    name: string;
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
