const DISCORD_PUBLIC_KEY = "8d94e372ac3e80ab90817a3cb6223405bdfa70cb3594b129d8d29ffbe24410b8";

const APPLICATION_ID = "1586920493578068072";
const GUILD_ID = "1586479809331204232";
const CATEGORY_ID = "1586912606671741019";

const API = "https://discord.com/api/v10";

function hexToBytes(hex) {
  return new Uint8Array(
    hex.match(/.{1,2}/g).map(byte => parseInt(byte, 16))
  );
}

async function verifyDiscordRequest(request, body) {
  const signature = request.headers.get("X-Signature-Ed25519");
  const timestamp = request.headers.get("X-Signature-Timestamp");

  if (!signature || !timestamp) return false;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(DISCORD_PUBLIC_KEY),
      { name: "Ed25519" },
      false,
      ["verify"]
    );

    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      hexToBytes(signature),
      new TextEncoder().encode(timestamp + body)
    );
  } catch {
    return false;
  }
}

function createModal() {
  return {
    type: 9,
    data: {
      custom_id: "criar-call-enviar-v1",
      title: "Criar Call Privada",
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "call_name",
              label: "Nome da sala",
              style: 1,
              min_length: 1,
              max_length: 32,
              required: true,
              placeholder: "Ex.: Grupo de Farm"
            }
          ]
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "call_limit",
              label: "Limite de participantes",
              style: 1,
              min_length: 1,
              max_length: 2,
              required: true,
              placeholder: "2, 3, 4, 5, 6, 10, 15 ou 0"
            }
          ]
        }
      ]
    }
  };
}

function getModalValue(components, customId) {
  for (const row of components || []) {
    for (const component of row.components || []) {
      if (component.custom_id === customId) {
        return component.value;
      }
    }
  }

  return null;
}

async function discordRequest(env, path, options = {}) {
  return fetch(`${API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
      "Content-Type": "application/json",
      ...options.headers
    }
  });
}

async function createVoiceChannel(env, interaction, nome, limite) {
  const userId =
    interaction.member?.user?.id ||
    interaction.user?.id;

  if (!userId) {
    throw new Error("Não foi possível identificar o criador da sala.");
  }

  const channelData = {
    name: nome,
    type: 2,
    parent_id: CATEGORY_ID,
    user_limit: Number(limite),
    permission_overwrites: [
      {
        id: GUILD_ID,
        type: 0,
        deny: "1024",
        allow: "0"
      },
      {
        id: userId,
        type: 1,
        allow: "3146752",
        deny: "0"
      }
    ]
  };

  const response = await discordRequest(
    env,
    `/guilds/${GUILD_ID}/channels`,
    {
      method: "POST",
      body: JSON.stringify(channelData)
    }
  );

  const result = await response.json();

  if (!response.ok) {
    throw new Error(
      result.message || "Não foi possível criar a sala."
    );
  }

  return result;
}

async function moveMemberToChannel(env, userId, channelId) {
  const response = await discordRequest(
    env,
    `/guilds/${GUILD_ID}/members/${userId}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        channel_id: channelId
      })
    }
  );

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(
      error.message || "Não foi possível transferir você para a sala."
    );
  }
}

async function sendFollowup(env, interaction, content) {
  return fetch(
    `${API}/webhooks/${APPLICATION_ID}/${interaction.token}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        content,
        flags: 64
      })
    }
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/register") {
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }

      let data;

      try {
        data = await request.json();
      } catch {
        return Response.json(
          { error: "JSON inválido." },
          { status: 400 }
        );
      }

      if (!env.REGISTER_SECRET || data.secret !== env.REGISTER_SECRET) {
        return Response.json(
          { error: "Não autorizado." },
          { status: 401 }
        );
      }

      if (!env.DISCORD_BOT_TOKEN) {
        return Response.json(
          { error: "Token do bot não configurado." },
          { status: 500 }
        );
      }

      const response = await discordRequest(
        env,
        `/applications/${APPLICATION_ID}/guilds/${GUILD_ID}/commands`,
        {
          method: "PUT",
          body: JSON.stringify([
            {
              name: "criar-call",
              description: "Criar uma sala de voz privada",
              type: 1
            }
          ])
        }
      );

      const result = await response.json();

      return Response.json(result, {
        status: response.status
      });
    }

    if (request.method !== "POST") {
      return new Response("TexugoBR Calls online.", {
        status: 200
      });
    }

    const body = await request.text();

    if (!(await verifyDiscordRequest(request, body))) {
      return new Response("Invalid request signature.", {
        status: 401
      });
    }

    let interaction;

    try {
      interaction = JSON.parse(body);
    } catch {
      return new Response("Invalid JSON.", {
        status: 400
      });
    }

    if (interaction.type === 1) {
      return Response.json({ type: 1 });
    }

    if (interaction.guild_id !== GUILD_ID) {
      return Response.json({
        type: 4,
        data: {
          content: "Este comando só pode ser utilizado no servidor TexugoBR.",
          flags: 64
        }
      });
    }

    if (
      interaction.type === 2 &&
      interaction.data?.name === "criar-call"
    ) {
      return Response.json(createModal());
    }

    if (
      interaction.type === 5 &&
      interaction.data?.custom_id === "criar-call-enviar-v1"
    ) {
      const nome = getModalValue(
        interaction.data.components,
        "call_name"
      );

      const limite = getModalValue(
        interaction.data.components,
        "call_limit"
      );

      const limitesValidos = ["0", "2", "3", "4", "5", "6", "10", "15"];

      if (!nome || !limitesValidos.includes(limite)) {
        return Response.json({
          type: 4,
          data: {
            content: "Dados inválidos. Confira o nome e o limite.",
            flags: 64
          }
        });
      }

      if (!env.DISCORD_BOT_TOKEN) {
        return Response.json({
          type: 4,
          data: {
            content: "O token do bot não está configurado.",
            flags: 64
          }
        });
      }

      const backgroundTask = (async () => {
        try {
          const userId =
            interaction.member?.user?.id ||
            interaction.user?.id;

          const channel = await createVoiceChannel(
            env,
            interaction,
            nome.trim(),
            limite
          );

          try {
            await moveMemberToChannel(
              env,
              userId,
              channel.id
            );

            await sendFollowup(
              env,
              interaction,
              `Sala criada! Você foi transferido para <#${channel.id}>.`
            );
          } catch (error) {
            await sendFollowup(
              env,
              interaction,
              `Sala criada: <#${channel.id}>. Porém, não consegui transferir você automaticamente. Verifique se você está conectado a um canal de voz e se o bot tem permissão para mover membros.`
            );
          }
        } catch (error) {
          await sendFollowup(
            env,
            interaction,
            `Não foi possível criar a sala: ${error.message}`
          );
        }
      })();

      ctx.waitUntil(backgroundTask);

      return Response.json({
        type: 5,
        data: {
          flags: 64
        }
      });
    }

    return Response.json({
      type: 4,
      data: {
        content: "Interação não reconhecida.",
        flags: 64
      }
    });
  }
};
