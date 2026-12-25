import type { PlannerMember } from "@/shared/planner";

export function memberLabel(member: PlannerMember): string {
    return `${member.name} (@${member.username})`;
}

export function resolveMember(members: PlannerMember[], input: string): PlannerMember | undefined {
    const text = input.trim().toLowerCase();
    const selected = members.filter((member) => memberLabel(member).toLowerCase() === text);
    if (selected.length) return selected.length === 1 ? selected[0] : undefined;
    const matches = members.filter(
        (member) => member.name.toLowerCase() === text || "@" + member.username.toLowerCase() === text
    );
    return matches.length === 1 ? matches[0] : undefined;
}
