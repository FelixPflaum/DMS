import type { CharacterRole } from "@/shared/wow";
import { useEffect, useLayoutEffect, useRef } from "react";
import { RoleIcon, roleLabels } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { RoleTarget } from "./types";

export default function RoleMenu({
    target,
    roles,
    choose,
    close,
}: {
    target: RoleTarget;
    roles: CharacterRole[];
    choose: (role: CharacterRole) => void;
    close: () => void;
}): JSX.Element {
    const panel = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const menu = panel.current!;
        menu.style.left = Math.max(8, Math.min(target.x, window.innerWidth - menu.offsetWidth - 8)) + "px";
        menu.style.top = Math.max(8, Math.min(target.y, window.innerHeight - menu.offsetHeight - 8)) + "px";
        menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
    }, [target, roles]);
    useEffect(() => {
        function outside(event: PointerEvent) {
            if (!panel.current?.contains(event.target as Node)) close();
        }
        document.addEventListener("pointerdown", outside, true);
        window.addEventListener("scroll", close, true);
        window.addEventListener("resize", close);
        return () => {
            document.removeEventListener("pointerdown", outside, true);
            window.removeEventListener("scroll", close, true);
            window.removeEventListener("resize", close);
        };
    }, [close]);
    return (
        <div
            ref={panel}
            className={`${common.contextMenu} ${styles.roleMenu}`}
            role="dialog"
            aria-label={`Role for ${target.slot.name}`}
            onKeyDown={(event) => {
                if (event.key === "Escape") close();
            }}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) close();
            }}
        >
            {roles.map((role) => (
                <button type="button" key={role} disabled={role === target.slot.role} onClick={() => choose(role)}>
                    <RoleIcon role={role} />
                    {roleLabels[role]}
                </button>
            ))}
        </div>
    );
}
