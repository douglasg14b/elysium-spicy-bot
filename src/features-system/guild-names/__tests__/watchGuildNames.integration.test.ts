import { ChannelType, Events } from 'discord.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DISCORD_CLIENT } from '../../../discordClient';
import { TestDiscord, type ServerChannel, type ServerGuild } from '../../../shared/__tests__/support/testDiscord';
import { database } from '../../data-persistence/database';
import { migrateTestDatabase } from '../../data-persistence/__tests__/support/migrateTestDatabase';
import { watchGuildNames } from '../initGuildNames';

/**
 * The startup sync and the gateway listeners, driven through the bot's own `DISCORD_CLIENT`
 * against TestDiscord, onto an in-memory SQLite built by the real migrations.
 *
 * One harness for the file: `DISCORD_CLIENT` is a singleton, and a discord.js client cannot
 * be handshaken again once destroyed.
 */

const discord = new TestDiscord();
let guild: ServerGuild;
let unlisted: ServerGuild;
let category: ServerChannel;
let general: ServerChannel;

/** A channel recorded as live whom the sync will not find in the server. */
const GHOST_CHANNEL_ID = '500000000000000099';

async function channelRow(channelId: string) {
    return database.selectFrom('channel_names').selectAll().where('channelId', '=', channelId).executeTakeFirst();
}

async function guildRow(guildId: string) {
    return database.selectFrom('guild_names').selectAll().where('guildId', '=', guildId).executeTakeFirst();
}

beforeAll(async () => {
    await migrateTestDatabase();
    guild = discord.createGuild({ name: 'Pacific Test' });
    unlisted = discord.createGuild({ name: 'Not Ours' });
    category = guild.createCategory({ name: 'Lounge' });
    general = guild.createTextChannel({ name: 'general', parent: category });
    const gossip = guild.createTextChannel({ name: 'gossip' });
    guild.createThread({ parent: gossip, name: 'a-thread' });
    unlisted.createTextChannel({ name: 'secret' });
    await database
        .insertInto('channel_names')
        .values({
            guildId: guild.id,
            channelId: GHOST_CHANNEL_ID,
            name: 'ghost',
            type: 0,
            parentId: null,
            deletedAt: null,
            firstSeenAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        })
        .execute();

    const client = await discord.start({ client: DISCORD_CLIENT });
    // Ready already, so the sync starts here rather than on a ClientReady.
    watchGuildNames(client, [guild.id]);
    await vi.waitFor(async () => {
        expect((await channelRow(GHOST_CHANNEL_ID))?.deletedAt).toBeInstanceOf(Date);
    });
});

afterAll(async () => {
    DISCORD_CLIENT.removeAllListeners(Events.GuildCreate);
    DISCORD_CLIENT.removeAllListeners(Events.GuildAvailable);
    DISCORD_CLIENT.removeAllListeners(Events.GuildUpdate);
    DISCORD_CLIENT.removeAllListeners(Events.GuildDelete);
    DISCORD_CLIENT.removeAllListeners(Events.ChannelCreate);
    DISCORD_CLIENT.removeAllListeners(Events.ChannelUpdate);
    DISCORD_CLIENT.removeAllListeners(Events.ChannelDelete);
    await discord.destroy();
});

describe('the startup sync', () => {
    it('records an allowed server and its channels with their kind and category', async () => {
        expect(await guildRow(guild.id)).toMatchObject({ name: 'Pacific Test', leftAt: null });
        expect(await channelRow(general.id)).toMatchObject({
            guildId: guild.id,
            name: 'general',
            type: ChannelType.GuildText,
            parentId: category.id,
            deletedAt: null,
        });
        expect(await channelRow(category.id)).toMatchObject({ name: 'Lounge', type: ChannelType.GuildCategory, parentId: null });
    });

    it('does not record a thread', async () => {
        const threads = await database
            .selectFrom('channel_names')
            .selectAll()
            .where('name', '=', 'a-thread')
            .execute();

        expect(threads).toEqual([]);
    });

    it('marks a recorded channel that is no longer in the server as deleted', async () => {
        expect(await channelRow(GHOST_CHANNEL_ID)).toMatchObject({ name: 'ghost', deletedAt: expect.any(Date) });
    });

    it('records nothing for a server off the allowed list', async () => {
        expect(await guildRow(unlisted.id)).toBeUndefined();
        expect(await database.selectFrom('channel_names').selectAll().where('guildId', '=', unlisted.id).execute()).toEqual([]);
    });
});

describe('the listeners', () => {
    it('records a channel created while running', async () => {
        const created = guild.createTextChannel({ name: 'fresh' });

        await vi.waitFor(async () => {
            expect(await channelRow(created.id)).toMatchObject({ name: 'fresh', deletedAt: null });
        });
    });

    it('takes a rename', async () => {
        general.rename('main-chat');

        await vi.waitFor(async () => {
            expect(await channelRow(general.id)).toMatchObject({ name: 'main-chat' });
        });
    });

    it('keeps a deleted channel’s name and marks it deleted', async () => {
        const doomed = guild.createTextChannel({ name: 'doomed' });
        await vi.waitFor(async () => {
            expect(await channelRow(doomed.id)).toBeDefined();
        });

        doomed.delete();

        await vi.waitFor(async () => {
            expect(await channelRow(doomed.id)).toMatchObject({ name: 'doomed', deletedAt: expect.any(Date) });
        });
    });
});
