import { createServer } from "http";
import apiApp from "./api/api.ts";
import { Logger } from "./Logger.ts";
import { checkDb } from "./database/database.ts";
import { Discordbot } from "./discordBot/Discordbot.ts";
import { ProfessionCommand } from "./discordBot/professionCommand.ts";
import { RecipeCommand } from "./discordBot/recipeCommand.ts";
import { getConfig } from "./config.ts";
import { initSettings } from "./configDynamic.ts";
import { startDecayCheck } from "./pointRules/decay.ts";

const logger = new Logger("Server");
const port = getConfig().httpPort;
const localOnly = getConfig().httpOnlyLocal;
const server = createServer();
server.on("request", apiApp);
server.setTimeout(30 * 1000);

async function start() {
    if (!(await checkDb())) {
        logger.logError("DB setup failed, exiting.");
        process.exit(1);
    }

    if (!(await initSettings())) {
        logger.logError("Dynamic setting init failed, exiting.");
        process.exit(1);
    }

    startDecayCheck();

    const bot = new Discordbot(getConfig().discordBotToken);
    apiApp.locals.discordBot = bot;
    const recipeCommand = new RecipeCommand();
    if (!(await recipeCommand.init())) {
        logger.logError("Recipe command initialization failed, exiting.");
        process.exit(1);
    }
    bot.registerCommand(new ProfessionCommand());
    bot.registerCommand(recipeCommand);
    bot.connect();

    if (localOnly) {
        server.listen(port, "localhost", () => {
            logger.log(`Started. Listening on localhost port ${port}.`);
        });
    } else {
        server.listen(port, () => {
            logger.log(`Started. Listening on port ${port}.`);
        });
    }
}

start();
