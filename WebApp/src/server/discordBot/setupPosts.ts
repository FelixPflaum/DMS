import type { APIEmbed, APIEmbedField, Client } from "discord.js";
import { benchStart, GROUP_SIZE, specRole } from "@/shared/planner";
import type { DiscordPostAction, RaidSetup, RaidSlot } from "@/shared/planner";
import { classData } from "@/shared/wow";
import type { SetupEmojis } from "./setupEmojis";

export class SetupPostError extends Error {}

function plainText(value: string): string {
    return value.replace(/[\r\n]/g, " ").replace(/[\\*_`~|<>]/g, "\\$&");
}

export function setupEmbed(setup: RaidSetup, icons: SetupEmojis): APIEmbed {
    const title = plainText(setup.title);
    // Interpret the scheduled time in the host's time zone on the raid day.
    const timestamp = Math.round(Date.parse(`${setup.day}T${setup.time}:00`) / 1000);
    const description = `<t:${timestamp}:F>`;
    const fields: APIEmbedField[] = [];
    const groups = Array.from({ length: setup.groupCount }, (): string[] => Array.from({ length: GROUP_SIZE }, () => "-"));
    const bench: string[] = [];
    function entry(slot: RaidSlot): string {
        const classIcon = icons.classes.get(slot.classId) ?? `[${classData[slot.classId].name}]`;
        return `${classIcon} ${icons.roles.get(specRole(slot.specId))} ${plainText(slot.name)}`;
    }
    for (const slot of [...setup.slots].sort((a, b) => a.position - b.position)) {
        if (slot.position >= benchStart) bench.push(entry(slot));
        else groups[Math.floor(slot.position / GROUP_SIZE)][slot.position % GROUP_SIZE] = entry(slot);
    }
    // Fill all three inline columns on every row, including the last, to keep widths consistent.
    const spacer = { name: "\u200b", value: "\u200b", inline: true };
    for (let first = 0; first < groups.length; first += 2) {
        for (const index of [first, first + 1]) {
            const rows = groups[index];
            fields.push(rows ? { name: `Group ${index + 1}`, value: rows.join("\n"), inline: true } : spacer);
        }
        fields.push(spacer);
    }
    let value = "";
    for (const row of bench) {
        if (value.length + row.length + 1 > 1024) {
            fields.push({ name: "Bench:", value });
            value = "";
        }
        value = value ? value + "\n" + row : row;
    }
    if (value) fields.push({ name: "Bench:", value: value });
    const length = fields.reduce(
        (size, field) => size + field.name.length + field.value.length,
        title.length + description.length
    );
    if (title.length > 256 || fields.length > 25 || length > 6000)
        throw new SetupPostError("This setup exceeds Discord’s embed limits. Shorten the title or reduce the bench.");
    return { title, description, fields };
}

export type SetupPostResult = Pick<RaidSetup, "discordChannel" | "discordPostId"> & { notice: string };

export async function manageSetupPost(
    client: Client,
    setup: RaidSetup,
    action: DiscordPostAction,
    preparePost: () => Promise<SetupEmojis>,
    mentionDiscordIds: string[] = []
): Promise<SetupPostResult> {
    if (setup.locked) throw new SetupPostError("The setup is locked.");
    if (!client.isReady()) throw new SetupPostError("The Discord bot is offline.");
    const { discordChannel, discordPostId: postId } = setup;
    if (!discordChannel) throw new SetupPostError("Select a Discord channel first.");
    if (action === "create" && postId) throw new SetupPostError("This setup already has a Discord post.");
    if (action !== "create" && !postId) throw new SetupPostError("This setup has no Discord post.");

    const missingChannel = {
        discordChannel: action === "delete" ? discordChannel : null,
        discordPostId: null,
        notice: action === "delete" ? "Discord post link removed." : "Discord channel not found. Channel selection cleared.",
    };
    const [serverId, channelId] = discordChannel.split(":");
    const guild = client.guilds.cache.get(serverId);
    if (!guild) return missingChannel;
    if (!guild.available) throw new SetupPostError("The Discord server is temporarily unavailable.");
    try {
        // Fetch on a cache miss before deciding that a saved channel is gone.
        const channel = await guild.channels.fetch(channelId);
        if (!channel) return missingChannel;
        if (!channel.isSendable()) {
            if (action === "delete") return missingChannel;
            throw new SetupPostError("The Discord bot cannot post in this channel.");
        }
        if (action === "delete") {
            await channel.messages.delete(postId!);
            return { discordChannel, discordPostId: null, notice: "Discord post deleted." };
        }
        const icons = await preparePost();
        const message = { embeds: [setupEmbed(setup, icons)], allowedMentions: { parse: [] } };

        // Add mentions for players in the setup
        const content = mentionDiscordIds.map((id) => `<@${id}>`).join(" ");
        if (content.length > 2000 || mentionDiscordIds.length > 100)
            throw new SetupPostError("Too many players to mention in one Discord post. Reduce the bench.");

        if (action === "create") {
            const sent = await channel.send({
                ...message,
                content: content || undefined,
                allowedMentions: { parse: [], users: mentionDiscordIds },
                nonce: `rs:${setup.id}:${setup.revision}`,
                enforceNonce: true,
            });
            return { discordChannel, discordPostId: sent.id, notice: "Setup posted to Discord." };
        }
        await channel.messages.edit(postId!, {
            ...message,
            content: content || undefined,
            allowedMentions: { parse: [], users: mentionDiscordIds },
        });
        return { discordChannel, discordPostId: postId, notice: "Discord post updated." };
    } catch (error) {
        if (error instanceof SetupPostError) throw error;
        const code = error instanceof Error && "code" in error ? error.code : undefined;
        if (code === 10003 || code === 10004) return missingChannel; // Unknown channel or guild
        if ((code === 10008 && action !== "create") || (action === "delete" && (code === 50001 || code === 50013))) {
            return { discordChannel, discordPostId: null, notice: "Discord post unavailable. Post link removed." };
        }
        throw new SetupPostError("Discord could not complete the request. Check the channel and bot permissions.");
    }
}
