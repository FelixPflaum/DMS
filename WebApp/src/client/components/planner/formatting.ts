import { CharacterRole } from "@/shared/wow";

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
