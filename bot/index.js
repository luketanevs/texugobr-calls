
import {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits,
  Events
} from "discord.js";

const TOKEN = process.env.DISCORD_BOT_TOKEN;

const GUILD_ID = "1586479809331204232";
const CATEGORY_ID = "1586912606671741019";

const ROLES_VOZ = [
  "1586513247027339507", // Texugos
  "1586586543965872268"  // Visitantes
];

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
const pendingCorrections = new Map();
const correctingChannels = new Set();

// IDENTIFICAR CALLS DA CATEGORIA

function isManagedChannel(channel) {
  return (
    channel &&
    channel.guildId === GUILD_ID &&
    channel.type === ChannelType.GuildVoice &&
    channel.parentId === CATEGORY_ID
  );
}

// VERIFICAR PERMISSÃO DE ATIVIDADE DE VOZ

function needsCorrection(channel) {
  return ROLES_VOZ.some(roleId => {
    const overwrite = channel.permissionOverwrites.cache.get(roleId);

    return (
      !overwrite ||
      !overwrite.allow.has(PermissionFlagsBits.UseVAD) ||
      overwrite.deny.has(PermissionFlagsBits.UseVAD)
    );
  });
}

// AGENDAR CORREÇÃO

function scheduleCorrection(channel) {
  if (!isManagedChannel(channel)) return;

  if (pendingCorrections.has(channel.id)) return;

  const timer = setTimeout(async () => {
    pendingCorrections.delete(channel.id);

    if (correctingChannels.has(channel.id)) {
      scheduleCorrection(channel);
      return;
    }

    correctingChannels.add(channel.id);

    try {
      const currentChannel = await channel.guild.channels.fetch(
        channel.id,
        { force: true }
      );

      if (!isManagedChannel(currentChannel)) return;

      let corrected = false;

      for (const roleId of ROLES_VOZ) {
        const overwrite =
          currentChannel.permissionOverwrites.cache.get(roleId);

        if (
          overwrite?.allow.has(PermissionFlagsBits.UseVAD) &&
          !overwrite?.deny.has(PermissionFlagsBits.UseVAD)
        ) {
          continue;
        }

        await currentChannel.permissionOverwrites.edit(
          roleId,
          {
            UseVAD: true
          },
          {
            reason: "Liberar atividade de voz para membros TexugoBR."
          }
        );

        corrected = true;
      }

      if (corrected) {
        console.log(
          `Atividade de voz corrigida: ${currentChannel.name}`
        );
      }

    } catch (error) {
      if (error.code !== 10003) {
        console.error(
          "Erro ao corrigir permissões da call:",
          error
        );
      }
    } finally {
      correctingChannels.delete(channel.id);
    }

  }, 1000);

  pendingCorrections.set(channel.id, timer);
}

// INICIALIZAÇÃO DO BOT

client.once(Events.ClientReady, async (readyClient) => {
  console.log(
    `TexugoBR Calls conectado como ${readyClient.user.tag}`
  );

  console.log("Monitoramento de calls ativado.");
  console.log("Correção automática de atividade de voz ativada.");

  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const channels = await guild.channels.fetch();

    for (const channel of channels.values()) {
      if (
        isManagedChannel(channel) &&
        needsCorrection(channel)
      ) {
        scheduleCorrection(channel);
      }
    }
  } catch (error) {
    console.error("Erro ao verificar calls existentes:", error);
  }
});

// CORRIGIR NOVAS CALLS

client.on(Events.ChannelCreate, (channel) => {
  if (
    isManagedChannel(channel) &&
    needsCorrection(channel)
  ) {
    scheduleCorrection(channel);
  }
});

// VERIFICAR ALTERAÇÕES NAS CALLS

client.on(Events.ChannelUpdate, (oldChannel, newChannel) => {
  if (
    isManagedChannel(newChannel) &&
    needsCorrection(newChannel)
  ) {
    scheduleCorrection(newChannel);
  }
});

// EXCLUIR CALLS VAZIAS AUTOMATICAMENTE

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const channelId = oldState.channelId;

  if (!channelId || channelId === newState.channelId) {
    return;
  }

  const oldChannel = oldState.channel;

  if (!isManagedChannel(oldChannel)) {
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

      if (!isManagedChannel(channel)) {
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
