import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { PlannerRequests, PlannerResult, RaidPlayer } from "@/shared/planner";
import { getSpec } from "@/shared/planner";
import { CharacterRole, type CharacterSpec } from "@/shared/wow";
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

export const roleLabels: Record<CharacterRole, string> = {
    [CharacterRole.Tank]: "Tank",
    [CharacterRole.Heal]: "Heal",
    [CharacterRole.Range]: "Ranged",
    [CharacterRole.Melee]: "Melee",
};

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
    multipleSpecs,
}: {
    name: string;
    specId: number;
    offspecs?: number[];
    owner?: string | null;
    multipleSpecs?: boolean;
}): JSX.Element {
    const spec = getSpec(specId);
    return (
        <span className={common.character}>
            <SpecIcon spec={spec} />
            <span className={`${common.characterName} classId${spec.class}`}>{name}</span>
            {offspecs.length > 0 && <>({offspecs.map((id) => id !== specId && <SpecIcon key={id} spec={getSpec(id)} />)})</>}
            {multipleSpecs && <strong aria-label="Multiple specs">*</strong>}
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
