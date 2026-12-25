import type { Client } from "discord.js";
import type { PlannerChannel } from "@/shared/planner";

export function postableChannels(client: Client): PlannerChannel[] | null {
    if (!client.isReady()) return null;
    const channels: PlannerChannel[] = [];
    for (const guild of client.guilds.cache.values()) {
        const bot = guild.members.me;
        if (!guild.available || !bot || bot.isCommunicationDisabled()) continue;
        const serverIcon = guild.iconURL({ size: 64 });
        for (const channel of guild.channels.cache.values()) {
            if (!channel.isSendable() || !channel.viewable) continue;
            if (channel.isVoiceBased()) continue;
            const permissions = channel.permissionsFor(bot);
            if (!permissions?.has("EmbedLinks")) continue;
            if (channel.isThread() ? !channel.sendable : !permissions.has("SendMessages")) continue;
            channels.push({
                serverId: guild.id,
                serverName: guild.name,
                serverIcon,
                channelId: channel.id,
                channelName: channel.name,
            });
        }
    }
    return channels.sort((a, b) => a.serverName.localeCompare(b.serverName) || a.channelName.localeCompare(b.channelName));
}
