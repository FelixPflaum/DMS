import type { Guild, RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import { Client, GatewayIntentBits, REST, Routes } from "discord.js";
import { Logger } from "../Logger";
import type { BotCommandBase } from "./BotCommandBase";
import { postableChannels } from "./channels";
import { allowedMembers, serverRoles } from "./members";
import type { PlannerDiscordRole, PlannerMember } from "@/shared/planner";
import type { DiscordPostAction, PlannerChannel, RaidSetup } from "@/shared/planner";
import { manageSetupPost, SetupPostError, type SetupPostResult } from "./setupPosts";
import { channelKey } from "@/shared/planner";
import { syncSetupEmojis } from "./setupEmojis";
import type { SetupEmojis } from "./setupEmojis";

export class Discordbot {
    private readonly token: string;
    private readonly client: Client;
    private readonly logger: Logger;
    private readonly commands: Map<string, BotCommandBase>;
    private setupEmojis?: Promise<SetupEmojis | undefined>;
    //readonly voiceManager: VoiceManager;

    constructor(token: string) {
        this.token = token;
        this.logger = new Logger("Discordbot");
        this.commands = new Map<string, BotCommandBase>();

        this.client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

        //this.voiceManager = new VoiceManager(this.client);

        this.client.on("ready", () => {
            this.logger.log("Logged in and ready.");
            this.loadSetupEmojis();
            for (const guild of this.client.guilds.cache.values()) {
                this.refreshCommandsForGuild(guild);
            }
        });

        this.client.on("guildCreate", (guild) => {
            this.refreshCommandsForGuild(guild);
        });

        this.client.on("interactionCreate", async (interaction) => {
            if (!interaction || (!interaction.isChatInputCommand() && !interaction.isAutocomplete())) return;
            const cmdName = interaction.commandName;
            const command = this.commands.get(cmdName);
            try {
                if (interaction.isAutocomplete()) {
                    if (command) await command.autocomplete(interaction);
                    else await interaction.respond([]);
                } else if (command) {
                    await command.execute(interaction);
                }
            } catch (error) {
                this.logger.logError(`Command ${cmdName} failed.`, error);
                if (interaction.isAutocomplete() && !interaction.responded) {
                    try {
                        await interaction.respond([]);
                    } catch (responseError) {
                        this.logger.logError("Could not send empty autocomplete response.", responseError);
                    }
                }
            }
        });
    }

    getPostableChannels(): PlannerChannel[] | null {
        return postableChannels(this.client);
    }

    getServerRoles(): PlannerDiscordRole[] | null {
        return serverRoles(this.client);
    }

    private memberCache?: { allowed: string; expires: number; members: Promise<PlannerMember[]> };

    getAllowedMembers(allowed: string): Promise<PlannerMember[]> {
        const cached = this.memberCache;
        if (cached?.allowed === allowed && cached.expires > Date.now()) return cached.members;
        const members = allowedMembers(this.client, allowed);
        this.memberCache = { allowed, expires: Date.now() + 30000, members };
        members.catch(() => {
            if (this.memberCache?.members === members) this.memberCache = undefined;
        });
        return members;
    }

    private loadSetupEmojis(): Promise<SetupEmojis | undefined> {
        if (!this.client.isReady()) return Promise.resolve(undefined);
        this.setupEmojis ??= syncSetupEmojis(this.client.application.emojis).catch((error) => {
            this.logger.logError("Could not sync raid setup emojis.", error);
            this.setupEmojis = undefined;
            return undefined;
        });
        return this.setupEmojis;
    }

    manageSetupPost(
        setup: RaidSetup,
        action: DiscordPostAction,
        allowed: boolean,
        mentionDiscordIds: string[]
    ): Promise<SetupPostResult> {
        const preparePost = async () => {
            if (!allowed) throw new SetupPostError("This Discord channel is not allowed.");
            if (!this.getPostableChannels()?.some((channel) => channelKey(channel) === setup.discordChannel))
                throw new SetupPostError("The Discord bot cannot post in this channel.");
            const icons = await this.loadSetupEmojis();
            if (!icons) throw new SetupPostError("Could not load Discord setup icons. Try again or check the bot logs.");
            return icons;
        };
        return manageSetupPost(this.client, setup, action, preparePost, mentionDiscordIds);
    }

    /**
     * Register a command.
     * @param command
     */
    registerCommand(command: BotCommandBase): void {
        if (this.client.isReady()) throw new Error("Bot is already logged in! Register commands before calling connect()!");
        if (this.commands.has(command.command)) throw new Error("Command with that name already registered!");
        this.commands.set(command.command, command);
    }

    /**
     * Refresh commands for a guild.
     * @param guild
     */
    private async refreshCommandsForGuild(guild: Guild): Promise<void> {
        this.logger.log(`Refreshing application commands for guild ${guild.name} (${guild.id})...`);

        const rest = new REST().setToken(this.token);
        const commands: RESTPostAPIChatInputApplicationCommandsJSONBody[] = [];

        for (const cmd of this.commands.values()) {
            commands.push(cmd.getPayload());
        }

        try {
            const clientId = this.client.user?.id;
            if (!clientId) throw new Error("Bot has no user?! Can't get client Id.");
            const data = await rest.put(Routes.applicationGuildCommands(clientId, guild.id), { body: commands });
            this.logger.log(
                `Successfully refreshed ${Array.isArray(data) ? data.length : "??"} application commands for guild ${guild.name} (${guild.id}).`
            );
        } catch (error) {
            this.logger.logError(`Failed to refresh commands in guild ${guild.name} (${guild.id})!`, error);
        }
    }

    /**
     * Connect the bot client.
     */
    async connect(): Promise<void> {
        if (this.client.isReady()) Promise.resolve();
        this.logger.log("Logging in...");
        await this.client.login(this.token);
    }

    /**
     * Disconnect the bot client.
     * @returns
     */
    disconnect(): Promise<void> {
        //this.voiceManager.destroy();
        return this.client.destroy();
    }
}
