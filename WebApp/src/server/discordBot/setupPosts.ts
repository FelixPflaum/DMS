import type { APIEmbed, APIEmbedField, Client } from "discord.js";
import { BENCH_START, GROUP_SIZE, getSpec } from "@/shared/planner";
import type { DiscordPostAction, PlannerNotice, RaidSetup, RaidSlot } from "@/shared/planner";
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
        const specIcon = icons.specs.get(slot.specId) ?? `[${getSpec(slot.specId).name}]`;
        return `${specIcon} ${plainText(slot.name)}`;
    }
    for (const slot of [...setup.slots].sort((a, b) => a.position - b.position)) {
        if (slot.position >= BENCH_START) bench.push(entry(slot));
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

export type SetupPostResult = Pick<RaidSetup, "discordChannel" | "discordPostId"> & { notice: PlannerNotice };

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

    const missingChannel: SetupPostResult = {
        discordChannel: action === "delete" ? discordChannel : null,
        discordPostId: null,
        notice:
            action === "delete"
                ? { type: "info", message: "Discord post link removed." }
                : { type: "warning", message: "Discord channel not found. Channel selection cleared." },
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
            return { discordChannel, discordPostId: null, notice: { type: "success", message: "Discord post deleted." } };
        }
        const icons = await preparePost();
        const embeds = [setupEmbed(setup, icons)];
        const content = mentionDiscordIds.map((id) => `<@${id}>`).join(" ");
        if (content.length > 2000 || mentionDiscordIds.length > 100)
            throw new SetupPostError("Too many players to mention in one Discord post. Reduce the bench.");
        if (action === "create") {
            const sent = await channel.send({
                embeds,
                content: content || undefined,
                allowedMentions: { parse: [], users: mentionDiscordIds },
                nonce: `rs:${setup.id}:${setup.revision}`,
                enforceNonce: true,
            });
            return {
                discordChannel,
                discordPostId: sent.id,
                notice: { type: "success", message: "Setup posted to Discord." },
            };
        }
        await channel.messages.edit(postId!, { embeds, content: content || null, allowedMentions: { parse: [] } });
        return { discordChannel, discordPostId: postId, notice: { type: "success", message: "Discord post updated." } };
    } catch (error) {
        if (error instanceof SetupPostError) throw error;
        const code = error instanceof Error && "code" in error ? error.code : undefined;
        if (code === 10003 || code === 10004) return missingChannel; // Unknown channel or guild
        if ((code === 10008 && action !== "create") || (action === "delete" && (code === 50001 || code === 50013))) {
            return {
                discordChannel,
                discordPostId: null,
                notice: { type: "warning", message: "Discord post unavailable. Post link removed." },
            };
        }
        throw new SetupPostError("Discord could not complete the request. Check the channel and bot permissions.");
    }
}
