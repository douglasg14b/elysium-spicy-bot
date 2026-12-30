// First, so everything after it logs as JSON lines (see its header).
import './features-system/logging/installStructuredLogging';
import { Events, InteractionType } from 'discord.js';
import { DISCORD_CLIENT } from './discordClient';
import { BOT_CONFIG } from './botConfig';
import { interactionsRegistry, registerCommandsWithDiscord } from './features-system/commands';
import { flashChatCommand, handleFlashChatCommand } from './features/flash-chat/flashChatCommand';
import { initFlashChat } from './features/flash-chat';
import { flagBotReady } from './healthcheck/botHearthbeat';
import { deployTicketSystemCommand, handleDeployTicketSystem, initTicketsFeature } from './features/tickets';
import { initChatAgent } from './features/chat-agent';
import { initBirthdayFeature, startBirthdayAnnouncementScheduler, stopBirthdayAnnouncementScheduler } from './features/birthday-tracker';
import { initActivityTracking } from './features-system/activity';
import { initGuildAllowlist } from './features-system/guild-allowlist';
import { initMemberNames } from './features-system/member-names';
import { initGuildNames } from './features-system/guild-names';
import { initLeveling, stopLeveling } from './features/leveling';
import { initWarnings } from './features/warnings';
import { initFlows, stopFlowRunScheduler } from './features/flows';
import { initProvisioning } from './features/provisioning';
import { startWebServer, stopWebServer } from './web/server';

interactionsRegistry.register(flashChatCommand, handleFlashChatCommand);
interactionsRegistry.register(deployTicketSystemCommand, handleDeployTicketSystem);
// Provisioning has no Discord surface. Journeys are per-guild rows and slash commands
// register globally, so a command could never offer a real journey picker — installing
// and tearing down guild resources belongs to the dashboard, which knows the guild.

// Keep the bot to the servers in ALLOWED_GUILD_IDS: a new join off the list is left,
// a server already joined is only logged. Before login, so it hears the first ClientReady.
initGuildAllowlist();

// Initialize ticket system handlers
initTicketsFeature();

// Initialize birthday tracker handlers
initBirthdayFeature();

// Record member activity (messages, reactions). Leveling consumes it through a
// subscriber, so it records whether or not leveling is enabled in a guild.
initActivityTracking();

// Remember who each member is, after they leave too, so the dashboard can name an id.
// Sweeps every allowed server's members once the client is ready.
initMemberNames();

// Remember what each server and channel is called, deleted channels included, so a query
// over any table holding a guild or channel id can join to a name.
initGuildNames();

// Initialize leveling system handlers
initLeveling();

// Initialize staff warnings
initWarnings();

// Tell guild-uploads which pictures journeys' message resources show, beside flows'
// own reader below, so an upload a journey still shows cannot be deleted.
initProvisioning();

// Initialize flow engine (headless node-graph flows). Awaited before the web
// server starts: blocks are discovered from the filesystem, and no flow surface
// may be reachable before that finishes.
await initFlows();

// Answer mentions and replies with the chat agent.
initChatAgent();

// Start the in-process web dashboard (no-op unless web env vars are set).
startWebServer();

// Register with Discord API
await registerCommandsWithDiscord(interactionsRegistry.getSlashCommandBuilders());

// Bot ready event
DISCORD_CLIENT.once(Events.ClientReady, async (readyClient) => {
    console.log(`✅ Bot is ready! Logged in as ${readyClient.user.tag}`);
    console.log(`🏠 Bot is in ${readyClient.guilds.cache.size} server(s)`);
    flagBotReady();

    // List all servers and channels the bot can see
    readyClient.guilds.cache.forEach((guild) => {
        console.log(`🏠 Server: ${guild.name} (ID: ${guild.id})`);
        const textChannels = guild.channels.cache.filter((ch) => ch.isTextBased());
        console.log(`📝 Text channels: ${textChannels.size}`);
    });

    // Keep birthday scheduler independent so another feature init cannot block announcements.
    startBirthdayAnnouncementScheduler(DISCORD_CLIENT);

    try {
        await initFlashChat();
    } catch (error) {
        console.error('❌ Failed to initialize flash chat feature:', error);
    }
});

// Emulate the "hello there" behavior Kat mentioned
DISCORD_CLIENT.on(Events.MessageCreate, (message) => {
    if (message.content === 'hello there') {
        const embed = {
            title: 'Why hello there!',
            image: { url: 'https://media.tenor.com/TQMe1Q1smGIAAAPo/general-kenobi-general-grievous.mp4' },
            color: 0x0099ff,
        };

        message.reply('Why hello there! https://media.tenor.com/TQMe1Q1smGIAAAPo/general-kenobi-general-grievous.mp4');
    }
});

// Handle errors gracefully
DISCORD_CLIENT.on(Events.Error, (error: Error) => {
    console.error('❌ Discord client error:', error);
});

process.on('unhandledRejection', (error: Error) => {
    console.error('❌ Unhandled promise rejection:', error);
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\n🛑 Shutting down bot...');

    // // Clear all pending timers
    // messageTimers.forEach((timer) => clearTimeout(timer));
    // messageTimers.clear();

    stopBirthdayAnnouncementScheduler();
    stopFlowRunScheduler();
    stopLeveling();
    stopWebServer();
    DISCORD_CLIENT.destroy();
    process.exit(0);
});

// Login with your bot token
DISCORD_CLIENT.login(BOT_CONFIG.botToken).catch((error) => {
    console.error('❌ Failed to login:', error.message);
    process.exit(1);
});

// Set up listener
DISCORD_CLIENT.on(Events.InteractionCreate, async (interaction) => {
    try {
        await interactionsRegistry.handleInteraction(interaction);
    } catch (error) {
        switch (interaction.type) {
            case InteractionType.ApplicationCommand:
                console.error(`🚨🚨 Fatal Error handling command ${interaction.commandName}:`, error);
                break;
            case InteractionType.ModalSubmit:
                console.error(`🚨🚨 Fatal Error handling modal submit ${interaction.customId}:`, error);
                break;
            case InteractionType.MessageComponent:
                console.error(`🚨🚨 Fatal Error handling message component ${interaction.customId}:`, error);
                break;
            default:
                console.error(`🚨🚨 Fatal Error handling interaction of type ${interaction.type}:`, error);
        }
    }
});
