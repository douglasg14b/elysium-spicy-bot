import {
    Events,
    type Client,
    type DMChannel,
    type Guild,
    type GuildBasedChannel,
    type NonThreadGuildBasedChannel,
} from 'discord.js';
import { DISCORD_CLIENT } from '../../discordClient';
import { ALLOWED_GUILD_IDS } from '../../environment';
import { isGuildAllowed } from '../guild-allowlist';
import { guildNamesRepo, type SeenChannel } from './data/guildNamesRepo';

let guildNamesInitialized = false;

/**
 * Keep `guild_names` and `channel_names` current from the gateway, and sync every server
 * once the client is ready. Call once, before login.
 */
export function initGuildNames(): void {
    if (guildNamesInitialized) return;
    guildNamesInitialized = true;
    watchGuildNames(DISCORD_CLIENT, ALLOWED_GUILD_IDS);
}

/** A channel the table records: anything in a server but a thread (see `ChannelNamesTable`). */
function isRecordedChannel(channel: GuildBasedChannel | DMChannel): channel is NonThreadGuildBasedChannel {
    return 'guild' in channel && !channel.isThread();
}

function seenChannel(channel: NonThreadGuildBasedChannel): SeenChannel {
    return { channelId: channel.id, name: channel.name, type: channel.type, parentId: channel.parentId };
}

/**
 * Record `guild` and every channel the client holds for it, and mark whichever channel was
 * recorded as live but is no longer there as deleted now. Everything is read from discord.js's
 * cache, which the Guilds intent fills for every channel the bot is in, whatever its permissions.
 */
export async function syncGuildNames(guild: Guild): Promise<void> {
    const channels = [...guild.channels.cache.values()].filter(isRecordedChannel);
    await guildNamesRepo.recordGuild(guild.id, guild.name);
    await guildNamesRepo.recordChannels(guild.id, channels.map(seenChannel));
    const markedDeleted = await guildNamesRepo.markMissingChannelsDeleted(
        guild.id,
        new Set(channels.map((channel) => channel.id)),
        new Date()
    );
    console.log(
        `🏷️ [guild-names] Recorded ${guild.name} (${guild.id}) and ${channels.length} channel(s); ${markedDeleted} no longer there.`
    );
}

/**
 * The listeners and the startup sync, for `client` and the servers `allowedGuildIds` allows
 * (`isGuildAllowed`) — an unlisted server is not recorded, as the dashboard does not serve it.
 *
 * Each listener logs a failure; none throws into the gateway. A server's channel
 * delete is only recorded for one the bot already holds a row for.
 */
export function watchGuildNames(client: Client, allowedGuildIds: readonly string[]): void {
    const allowed = (guildId: string): boolean => isGuildAllowed(guildId, allowedGuildIds);
    const logFailure = (what: string) => (error: unknown) => {
        console.error(`❌ [guild-names] Error recording ${what}:`, error);
    };

    // A server joined while running, one found at connect, and one back from an outage.
    const syncOne = (guild: Guild): void => {
        if (allowed(guild.id)) void syncGuildNames(guild).catch(logFailure(`server ${guild.id}`));
    };
    client.on(Events.GuildCreate, syncOne);
    client.on(Events.GuildAvailable, syncOne);

    client.on(Events.GuildUpdate, (oldGuild, newGuild) => {
        if (!allowed(newGuild.id) || oldGuild.name === newGuild.name) return;
        void guildNamesRepo.recordGuild(newGuild.id, newGuild.name).catch(logFailure('a server rename'));
    });

    // discord.js emits GuildDelete only when the bot is removed; an outage is GuildUnavailable.
    client.on(Events.GuildDelete, (guild) => {
        if (!allowed(guild.id)) return;
        void guildNamesRepo.recordGuildLeft(guild.id, new Date()).catch(logFailure('leaving a server'));
    });

    client.on(Events.ChannelCreate, (channel) => {
        if (!isRecordedChannel(channel) || !allowed(channel.guild.id)) return;
        void guildNamesRepo
            .recordChannels(channel.guild.id, [seenChannel(channel)])
            .catch(logFailure('a channel create'));
    });

    // Fires for any change, permission overwrites included; only these three are recorded.
    client.on(Events.ChannelUpdate, (oldChannel, newChannel) => {
        if (!isRecordedChannel(newChannel) || !allowed(newChannel.guild.id)) return;
        if (
            isRecordedChannel(oldChannel) &&
            oldChannel.name === newChannel.name &&
            oldChannel.type === newChannel.type &&
            oldChannel.parentId === newChannel.parentId
        ) {
            return;
        }
        void guildNamesRepo
            .recordChannels(newChannel.guild.id, [seenChannel(newChannel)])
            .catch(logFailure('a channel update'));
    });

    client.on(Events.ChannelDelete, (channel) => {
        if (!isRecordedChannel(channel) || !allowed(channel.guild.id)) return;
        void guildNamesRepo.recordChannelDeleted(channel.id, new Date()).catch(logFailure('a channel delete'));
    });

    const syncAll = (readyClient: Client<true>): void => {
        for (const guild of readyClient.guilds.cache.values()) {
            if (guild.available) syncOne(guild);
        }
    };
    if (client.isReady()) {
        syncAll(client);
    } else {
        client.once(Events.ClientReady, syncAll);
    }
}
