import type { Client } from "discord.js";
import type { PlannerDiscordRole, PlannerMember } from "@/shared/planner";

export function serverRoles(client: Client): PlannerDiscordRole[] | null {
    if (!client.isReady()) return null;
    const roles: PlannerDiscordRole[] = [];
    for (const guild of client.guilds.cache.values()) {
        if (!guild.available) continue;
        const serverIcon = guild.iconURL({ size: 64 });
        for (const role of guild.roles.cache.values()) {
            roles.push({ serverId: guild.id, serverName: guild.name, serverIcon, roleId: role.id, roleName: role.name });
        }
    }
    return roles.sort((a, b) => a.serverName.localeCompare(b.serverName) || a.roleName.localeCompare(b.roleName));
}

export async function allowedMembers(client: Client, allowed: string): Promise<PlannerMember[]> {
    if (!allowed) return [];
    if (!client.isReady()) throw new Error("Discord bot is offline.");
    const servers = new Map<string, Set<string>>();
    for (const pair of allowed.split(",")) {
        const [server, role] = pair.split(":");
        if (!servers.has(server)) servers.set(server, new Set());
        servers.get(server)!.add(role);
    }
    const members = new Map<string, PlannerMember>();
    for (const [server, roles] of servers) {
        const guild = client.guilds.cache.get(server);
        if (!guild?.available) continue;
        let after: string | undefined;
        // The gateway cache can be incomplete. Page through each configured guild once.
        for (;;) {
            const page = await guild.members.list({ limit: 1000, after, cache: false });
            for (const member of page.values()) {
                if (members.has(member.id) || !member.roles.cache.some((role) => roles.has(role.id))) continue;
                members.set(member.id, {
                    id: member.id,
                    name: member.displayName,
                    username: member.user.username,
                    avatar: member.displayAvatarURL({ size: 64 }),
                });
            }
            if (page.size < 1000) break;
            after = page.lastKey();
        }
    }
    return [...members.values()].sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username));
}
