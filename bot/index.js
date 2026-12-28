
import {
  Client,
  GatewayIntentBits,
  ChannelType,
  Events
} from "discord.js";

const TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = "1586479809331204232";
const CATEGORY_ID = "1586912606671741019";

if (!TOKEN) {
  throw new Error("DISCORD_BOT_TOKEN não foi configurado.");
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const pendingDeletions = new Map();

client.once(Events.ClientReady, (readyClient) => {
  console.log(`TexugoBR Calls conectado como ${readyClient.user.tag}`);
  console.log("Monitoramento de calls ativado.");
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const channelId = oldState.channelId;

  if (!channelId || channelId === newState.channelId) {
    return;
  }

  const oldChannel = oldState.channel;

  if (
    !oldChannel ||
    oldChannel.type !== ChannelType.GuildVoice ||
    oldChannel.parentId !== CATEGORY_ID
  ) {
    return;
  }

  if (oldChannel.members.size > 0) {
    return;
  }

  if (pendingDeletions.has(channelId)) {
    return;
  }

  const deletionTimer = setTimeout(async () => {
    try {
      const channel = await oldState.guild.channels.fetch(channelId);

      if (
        !channel ||
        channel.type !== ChannelType.GuildVoice ||
        channel.parentId !== CATEGORY_ID
      ) {
        return;
      }

      if (channel.members.size === 0) {
        await channel.delete("Call vazia automaticamente.");
        console.log(`Call vazia excluída: ${channel.name}`);
      }
    } catch (error) {
      if (error.code !== 10003) {
        console.error("Erro ao excluir call:", error);
      }
    } finally {
      pendingDeletions.delete(channelId);
    }
  }, 5000);

  pendingDeletions.set(channelId, deletionTimer);
});

client.login(TOKEN);

