import type { APIEmbed, APIEmbedField, Client } from "discord.js";
import { benchStart } from "@/shared/planner";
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
    const groups = Array.from({ length: setup.groupCount }, (): string[] => Array.from({ length: 5 }, () => "-"));
    const bench: string[] = [];
    function entry(slot: RaidSlot): string {
        const classIcon = icons.get(slot.classId) ?? `[${classData[slot.classId].name}]`;
        return `${classIcon} ${icons.get(slot.role)} ${plainText(slot.name)}`;
    }
    for (const slot of [...setup.slots].sort((a, b) => a.position - b.position)) {
        if (slot.position >= benchStart) bench.push(entry(slot));
        else groups[Math.floor(slot.position / 5)][slot.position % 5] = entry(slot);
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

export async function manageSetupPost(
    client: Client,
    setup: RaidSetup,
    action: DiscordPostAction,
    icons: SetupEmojis
): Promise<string | null> {
    if (!client.isReady()) throw new SetupPostError("The Discord bot is offline.");
    if (!setup.discordChannel) throw new SetupPostError("Select a Discord channel first.");
    const [serverId, channelId] = setup.discordChannel.split(":");
    const channel = client.guilds.cache.get(serverId)?.channels.cache.get(channelId);
    if (!channel?.isSendable()) throw new SetupPostError("The Discord channel is unavailable.");
    const postId = setup.discordPostId;
    try {
        if (action === "delete") {
            if (!postId) throw new SetupPostError("This setup has no Discord post.");
            await channel.messages.delete(postId);
            return null;
        }
        const message = { embeds: [setupEmbed(setup, icons)], allowedMentions: { parse: [] } };
        if (action === "create") {
            if (postId) throw new SetupPostError("This setup already has a Discord post.");
            const sent = await channel.send({
                ...message,
                nonce: `rs:${setup.id}:${setup.revision}`,
                enforceNonce: true,
            });
            return sent.id;
        }
        if (!postId) throw new SetupPostError("This setup has no Discord post.");
        // Clear the text of posts created before the embed format.
        await channel.messages.edit(postId, { ...message, content: null });
        return postId;
    } catch (error) {
        if (error instanceof SetupPostError) throw error;
        if (error instanceof Error && "code" in error && error.code === 10008) {
            // The message was already removed in Discord.
            if (action === "delete") return null;
            throw new SetupPostError(
                "The message no longer exists. Use Delete Post to clear the link before posting again."
            );
        }
        throw new SetupPostError("Discord could not complete the request. Check the channel and bot permissions.");
    }
}
