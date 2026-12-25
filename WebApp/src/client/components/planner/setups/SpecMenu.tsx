import { getSpec } from "@/shared/planner";
import { useEffect, useLayoutEffect, useRef } from "react";
import { SpecIcon } from "../PlannerControls";
import common from "@/client/styles/planner/planner.module.css";
import styles from "@/client/styles/planner/setups.module.css";

import type { SpecTarget } from "./types";

export default function SpecMenu({
    target,
    specs,
    choose,
    close,
}: {
    target: SpecTarget;
    specs: number[];
    choose: (specId: number) => void;
    close: () => void;
}): JSX.Element {
    const panel = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const menu = panel.current!;
        menu.style.left = Math.max(8, Math.min(target.x, window.innerWidth - menu.offsetWidth - 8)) + "px";
        menu.style.top = Math.max(8, Math.min(target.y, window.innerHeight - menu.offsetHeight - 8)) + "px";
        menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
    }, [target, specs]);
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
            className={`${common.contextMenu} ${styles.specMenu}`}
            role="dialog"
            aria-label={`Spec for ${target.slot.name}`}
            onKeyDown={(event) => {
                if (event.key === "Escape") close();
            }}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) close();
            }}
        >
            {specs.map(getSpec).map((spec) => (
                <button
                    type="button"
                    key={spec.specId}
                    disabled={spec.specId === target.slot.specId}
                    onClick={() => choose(spec.specId)}
                >
                    <SpecIcon spec={spec} />
                    {spec.name}
                </button>
            ))}
        </div>
    );
}
