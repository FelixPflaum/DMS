import { Link } from "react-router-dom";
import styles from "./header.module.css";
import { useAuthContext } from "../AuthProvider";
import { AccPermissions } from "@/shared/permissions";
import { useEffect, useRef, useState } from "react";
import { apiGet } from "../serverApi";
import type { ApiPlayerEntry, ApiSelfPlayerRes } from "@/shared/types";
import { useToaster } from "./toaster/Toaster";
import { strings } from "@/shared/strings";

const compactScreen = window.matchMedia("(max-width: 64rem)");

const Header = (): JSX.Element => {
    const [compact, setCompact] = useState(compactScreen.matches);
    const menu = useRef<HTMLDialogElement>(null);
    const [ownChars, setOwnChars] = useState<ApiPlayerEntry[] | undefined>();
    const authctx = useAuthContext();
    const toaster = useToaster();

    useEffect(() => {
        const updateLayout = () => setCompact(compactScreen.matches);
        compactScreen.addEventListener("change", updateLayout);
        return () => compactScreen.removeEventListener("change", updateLayout);
    }, []);

    useEffect(() => {
        if (!authctx.user) return;
        apiGet<ApiSelfPlayerRes>("/api/players/self").then((playersRes) => {
            if (playersRes.error) {
                return toaster.addToast("Loading Players Failed", playersRes.error, "error");
            }
            if (playersRes.myChars.length > 0) setOwnChars(playersRes.myChars);
        });
    }, [authctx.user]);

    if (!authctx.user) return <></>;

    const buttons: { link?: { text: string; path: string }; elem?: JSX.Element; permission?: AccPermissions }[] = [
        { link: { text: "Settings", path: "/settings" }, permission: AccPermissions.SETTINGS_VIEW },
        { link: { text: "Auditlog", path: "/audit" }, permission: AccPermissions.AUDIT_VIEW },
        { link: { text: "Users", path: "/users" }, permission: AccPermissions.USERS_VIEW },
        {
            elem: <span key="spacer1" className={styles.headerSpacer}></span>,
            permission: AccPermissions.USERS_VIEW | AccPermissions.AUDIT_VIEW | AccPermissions.SETTINGS_VIEW,
        },
        { link: { text: "Addon Settings", path: "/addonsettings" }, permission: AccPermissions.ADDON_SETTINGS_VIEW },
        { link: { text: "Import", path: "/import" }, permission: AccPermissions.DATA_IMPORT },
        { link: { text: "Export", path: "/export" } },
        { link: { text: "Import-Logs", path: "/importlogs" }, permission: AccPermissions.DATA_MANAGE },
        { elem: <span key="spacer2" className={styles.headerSpacer}></span> },
        { link: { text: "Players", path: "/players" }, permission: AccPermissions.DATA_VIEW },
        { link: { text: strings.point + " History", path: "/pointhistory" }, permission: AccPermissions.DATA_VIEW },
        { link: { text: "Loot History", path: "/loothistory" }, permission: AccPermissions.DATA_VIEW },
        { elem: <span key="spacer3" className={styles.headerSpacer}></span> },
        { link: { text: "Professions", path: "/professions" } },
        { elem: <span key="spacer4" className={styles.headerSpacer}></span> },
        { link: { text: "Raid Planner", path: "/raid-planner/setups" }, permission: AccPermissions.PLANNER_VIEW },
    ];

    const charButtons: JSX.Element[] = [];
    if (ownChars) {
        for (const char of ownChars) {
            charButtons.push(
                <Link
                    key={char.playerName}
                    className={`${styles.headerButton} classId${char.classId}`}
                    to={`/profile?name=${char.playerName}`}
                >
                    {char.playerName}
                </Link>
            );
        }
    }

    const buttonElems: JSX.Element[] = [];
    for (const btn of buttons) {
        if (!btn.permission || authctx.hasPermission(btn.permission)) {
            if (btn.elem) {
                buttonElems.push(btn.elem);
            } else if (btn.link) {
                buttonElems.push(
                    <Link key={btn.link.path} className={styles.headerButton} to={btn.link.path}>
                        {btn.link.text}
                    </Link>
                );
            }
        }
    }

    const navigation = (
        <nav className={styles.navigation} aria-label="Main">
            {buttonElems}
            {charButtons.length > 0 && <div className={styles.headerOwnChars}>{charButtons}</div>}
        </nav>
    );

    return (
        <header className={styles.headerWrap}>
            {compact ? (
                <>
                    <button
                        className={styles.headerButton}
                        aria-label="Open menu"
                        aria-haspopup="dialog"
                        onClick={() => menu.current?.showModal()}
                    >
                        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M2 5h20M2 12h20M2 19h20" stroke="currentColor" strokeWidth="2" />
                        </svg>
                    </button>
                    <dialog
                        ref={menu}
                        className={styles.menu}
                        aria-label="Main menu"
                        onClick={(event) => {
                            if (event.target === event.currentTarget || (event.target as Element).closest("a")) {
                                event.currentTarget.close();
                            }
                        }}
                    >
                        {navigation}
                        <button className={styles.closeButton} aria-label="Close menu" onClick={() => menu.current?.close()}>
                            ×
                        </button>
                    </dialog>
                </>
            ) : (
                navigation
            )}
            <div className={styles.headerUserInfo}>
                <span className={styles.headerUserLabel}>Logged in as:</span>
                <span className={styles.headerUserName}>{authctx.user.userName}</span>
                <button className={styles.headerButton} onClick={authctx.logout}>
                    Logout
                </button>
            </div>
        </header>
    );
};

export default Header;
