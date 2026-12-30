/**
 * Guild and channel names: what each server and channel is called, kept after the bot leaves
 * or the channel is deleted, so a query over any table holding a `guild_id` or `channel_id`
 * (`activity_events`, `tickets`, …) can join to a name. The dashboard does not read it yet.
 *
 * Under `features-system/` because it serves every feature, and it imports no feature
 * (`src/shared/__tests__/dependencyDirection.test.ts`). The bot keeps it current
 * (`initGuildNames`); threads are not recorded.
 */
export { initGuildNames } from './initGuildNames';
export type { ChannelNameRow, GuildNameRow } from './data/guildNamesSchema';
