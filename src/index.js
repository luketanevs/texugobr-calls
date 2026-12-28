const DISCORD_PUBLIC_KEY = "8d94e372ac3e80ab90817a3cb6223405bdfa70cb3594b129d8d29ffbe24410b8";

const APPLICATION_ID = "1586920493578068072";
const GUILD_ID = "1586479809331204232";
const CATEGORY_ID = "1586912606671741019";
const CREATE_CALL_TEXT_CHANNEL_ID = "1586912815631966288";

const STAFF_ROLE_ID = "1586509337571102833";
const STAFF_JUNIOR_ROLE_ID = "1586620152751853679";

const API = "https://discord.com/api/v10";

const VIEW_CHANNEL = 1024n;
const CONNECT = 1048576n;
const SPEAK = 2097152n;
const USE_VAD = 33554432n;
const MANAGE_CHANNELS = 16n;

const VIEW_CONNECT = VIEW_CHANNEL + CONNECT;
const GUEST_PERMISSIONS = VIEW_CHANNEL + CONNECT + SPEAK + USE_VAD;
const CREATOR_PERMISSIONS = VIEW_CONNECT + MANAGE_CHANNELS;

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
      title: "Criar Call",
      components: [
        {
          type: 18,
          label: "Nome da sala",
          component: {
            type: 4,
            custom_id: "call_name",
            style: 1,
            min_length: 1,
            max_length: 32,
            required: true,
            placeholder: "Ex.: Grupo de Farm"
          }
        },
        {
          type: 18,
          label: "Limite de participantes",
          component: {
            type: 3,
            custom_id: "call_limit",
            placeholder: "Escolha o limite",
            options: [
              { label: "2 participantes", value: "2" },
              { label: "5 participantes", value: "5" },
              { label: "10 participantes", value: "10" },
              { label: "Sem limite", value: "0" }
            ]
          }
        },
        {
          type: 18,
          label: "Tipo de sala",
          component: {
            type: 3,
            custom_id: "call_type",
            placeholder: "Escolha a privacidade",
            options: [
              {
                label: "Aberta",
                value: "open",
                description: "Todos podem entrar."
              },
              {
                label: "Fechada",
                value: "closed",
                description: "Somente autorizados podem entrar."
              }
            ]
          }
        },
        {
          type: 18,
          label: "Convidar pessoas",
          description: "Opcional. Você pode escolher até 10 pessoas.",
          component: {
            type: 5,
            custom_id: "call_guests",
            placeholder: "Selecione os convidados",
            min_values: 0,
            max_values: 10,
            required: false
          }
        }
      ]
    }
  };
}

function findComponent(components, customId) {
  for (const item of components || []) {
    if (item.custom_id === customId) {
      return item;
    }

    const nestedComponents =
      item.components ||
      (item.component ? [item.component] : []);

    const nested = findComponent(nestedComponents, customId);

    if (nested) return nested;
  }

  return null;
}

function getModalValue(components, customId) {
  const component = findComponent(components, customId);

  if (!component) return null;

  if (Array.isArray(component.values)) {
    return component.values[0] ?? null;
  }

  return component.value ?? null;
}

function getModalValues(components, customId) {
  const component = findComponent(components, customId);

  if (!component) return [];

  return Array.isArray(component.values)
    ? component.values
    : [];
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

async function createVoiceChannel(
  env,
  interaction,
  nome,
  limite,
  tipo,
  convidados
) {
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
    user_limit: Number(limite)
  };

  if (tipo === "closed") {
    const overwrites = [
      {
        id: GUILD_ID,
        type: 0,
        allow: "0",
        deny: String(VIEW_CONNECT)
      },
      {
        id: STAFF_ROLE_ID,
        type: 0,
        allow: String(VIEW_CONNECT),
        deny: "0"
      },
      {
        id: STAFF_JUNIOR_ROLE_ID,
        type: 0,
        allow: String(VIEW_CONNECT),
        deny: "0"
      },
      {
        id: userId,
        type: 1,
        allow: String(CREATOR_PERMISSIONS),
        deny: "0"
      }
    ];

    for (const guestId of convidados) {
      if (guestId === userId) continue;

      overwrites.push({
        id: guestId,
        type: 1,
        allow: String(GUEST_PERMISSIONS),
        deny: "0"
      });
    }

    channelData.permission_overwrites = overwrites;
  }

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

  if (response.ok) {
    return true;
  }

  const error = await response.json().catch(() => ({}));

  // O Discord retorna este código quando o membro não está conectado em uma call.
  if (Number(error.code) === 40032) {
    return false;
  }

  throw new Error(
    error.message || "Não foi possível transferir o membro para a sala."
  );
}

async function sendInviteDM(env, guestId, creatorId, channel) {
  try {
    const dmResponse = await discordRequest(
      env,
      "/users/@me/channels",
      {
        method: "POST",
        body: JSON.stringify({
          recipient_id: guestId
        })
      }
    );

    const dm = await dmResponse.json();

    if (!dmResponse.ok) {
      return false;
    }

    const channelUrl =
      `https://discord.com/channels/${GUILD_ID}/${channel.id}`;

    const messageResponse = await discordRequest(
      env,
      `/channels/${dm.id}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content:
            `<@${creatorId}> convidou você para a call **${channel.name}**.`,
          allowed_mentions: {
            users: [creatorId]
          },
          components: [
            {
              type: 1,
              components: [
                {
                  type: 2,
                  style: 5,
                  label: "Entrar na call",
                  url: channelUrl
                }
              ]
            }
          ]
        })
      }
    );

    return messageResponse.ok;
  } catch {
    return false;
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

async function getChannel(env, channelId) {
  const response = await discordRequest(
    env,
    `/channels/${channelId}`
  );

  if (!response.ok) {
    throw new Error("Não foi possível localizar essa sala.");
  }

  return response.json();
}

function hasBit(value, bit) {
  try {
    return (BigInt(value || "0") & bit) === bit;
  } catch {
    return false;
  }
}

async function handleCreateCall(env, interaction, ctx) {
  const components = interaction.data.components;

  const nome = getModalValue(components, "call_name");
  const limite = getModalValue(components, "call_limit");
  const tipo = getModalValue(components, "call_type");
  const convidados = [
    ...new Set(getModalValues(components, "call_guests"))
  ];

  const limitesValidos = ["0", "2", "5", "10"];

  if (
    !nome ||
    !limitesValidos.includes(limite) ||
    !["open", "closed"].includes(tipo) ||
    convidados.length > 10
  ) {
    return Response.json({
      type: 4,
      data: {
        content: "Dados inválidos. Confira as opções do formulário.",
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
        limite,
        tipo,
        convidados
      );

      let transferMessage = "";

      try {
        const moved = await moveMemberToChannel(
          env,
          userId,
          channel.id
        );

        transferMessage = moved
          ? " Você foi transferido para a sala."
          : " Não consegui transferir você automaticamente.";
      } catch {
        transferMessage = " Não consegui transferir você automaticamente.";
      }

      let movidos = 0;
      let enviados = 0;
      let falhas = 0;

      for (const guestId of convidados) {
        if (guestId === userId) continue;

        try {
          const moved = await moveMemberToChannel(
            env,
            guestId,
            channel.id
          );

          if (moved) {
            movidos++;
            continue;
          }

          const sent = await sendInviteDM(
            env,
            guestId,
            userId,
            channel
          );

          if (sent) {
            enviados++;
          } else {
            falhas++;
          }
        } catch (error) {
          console.error(
            `Falha ao encaminhar o convidado ${guestId}:`,
            error.message
          );
          falhas++;
        }
      }

      let inviteMessage = "";

      if (convidados.length > 0) {
        inviteMessage =
          ` Convidados movidos automaticamente: ${movidos}.` +
          ` Convites enviados por mensagem: ${enviados}.` +
          (falhas > 0 ? ` Falhas: ${falhas}.` : "");
      }

      await sendFollowup(
        env,
        interaction,
        `Sala criada com sucesso: <#${channel.id}>.${transferMessage}${inviteMessage}`
      );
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

async function handleInviteCall(env, interaction, ctx) {
  const options = interaction.data.options || [];

  const channelId = options.find(option => option.name === "canal")?.value;
  const guestId = options.find(option => option.name === "pessoa")?.value;

  const inviterId = interaction.member?.user?.id;
  const roles = interaction.member?.roles || [];

  if (!channelId || !guestId || !inviterId) {
    return Response.json({
      type: 4,
      data: {
        content: "Não foi possível identificar a sala ou a pessoa.",
        flags: 64
      }
    });
  }

  if (guestId === inviterId) {
    return Response.json({
      type: 4,
      data: {
        content: "Você não pode convidar a si mesmo.",
        flags: 64
      }
    });
  }

  const backgroundTask = (async () => {
    try {
      const channel = await getChannel(env, channelId);

      if (
        channel.type !== 2 ||
        channel.parent_id !== CATEGORY_ID
      ) {
        throw new Error("Selecione uma call temporária do TexugoBR.");
      }

      const isStaff =
        roles.includes(STAFF_ROLE_ID) ||
        roles.includes(STAFF_JUNIOR_ROLE_ID);

      const creatorOverwrite =
        channel.permission_overwrites?.find(
          overwrite =>
            overwrite.id === inviterId &&
            overwrite.type === 1
        );

      const isCreator =
        creatorOverwrite &&
        hasBit(creatorOverwrite.allow, MANAGE_CHANNELS);

      if (!isStaff && !isCreator) {
        throw new Error(
          "Somente o criador da sala ou a Staff pode convidar pessoas."
        );
      }

      const everyoneOverwrite =
        channel.permission_overwrites?.find(
          overwrite =>
            overwrite.id === GUILD_ID &&
            overwrite.type === 0
        );

      const isClosed =
        everyoneOverwrite &&
        hasBit(everyoneOverwrite.deny, VIEW_CHANNEL);

      if (isClosed) {
        const permissionResponse = await discordRequest(
          env,
          `/channels/${channelId}/permissions/${guestId}`,
          {
            method: "PUT",
            body: JSON.stringify({
              type: 1,
              allow: String(GUEST_PERMISSIONS),
              deny: "0"
            })
          }
        );

        if (!permissionResponse.ok) {
          throw new Error("Não foi possível liberar o acesso do convidado.");
        }
      }

      const moved = await moveMemberToChannel(
        env,
        guestId,
        channelId
      );

      if (moved) {
        await sendFollowup(
          env,
          interaction,
          `<@${guestId}> já estava em uma call e foi transferido automaticamente para **${channel.name}**.`
        );
        return;
      }

      const sent = await sendInviteDM(
        env,
        guestId,
        inviterId,
        channel
      );

      if (!sent) {
        throw new Error(
          "A pessoa está desconectada e não recebeu a mensagem. Ela pode estar com as DMs bloqueadas."
        );
      }

      await sendFollowup(
        env,
        interaction,
        `Convite enviado por mensagem para <@${guestId}> na sala **${channel.name}**.`
      );
    } catch (error) {
      await sendFollowup(
        env,
        interaction,
        `Não foi possível enviar o convite: ${error.message}`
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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/publicar-criar-call") {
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
        `/channels/${CREATE_CALL_TEXT_CHANNEL_ID}/messages`,
        {
          method: "POST",
          body: JSON.stringify({
            content:
              "## 🔊 Criação de Call Privada\n\n" +
              "Precisa de um espaço para jogar, conversar ou organizar seu grupo?\n\n" +
              "Clique no botão abaixo para criar sua própria sala de voz privada!\n\n" +
              "Você poderá gerenciar sua sala, controlar quem pode entrar e organizar suas partidas com mais facilidade.\n\n" +
              "**Sua sala, suas regras!**\n\n" +
              "Ao ficar vazia, a sala será removida automaticamente.",
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 2,
                    style: 1,
                    label: "Criar minha Call",
                    custom_id: "abrir-form-criar-call-v1"
                  }
                ]
              }
            ]
          })
        }
      );

      const result = await response.json();

      return Response.json(result, {
        status: response.status
      });
    }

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
              description: "Criar uma sala de voz",
              type: 1
            },
            {
              name: "convidar-call",
              description: "Convidar alguém para uma call temporária",
              type: 1,
              options: [
                {
                  name: "canal",
                  description: "Call para a qual deseja convidar",
                  type: 7,
                  required: true,
                  channel_types: [2]
                },
                {
                  name: "pessoa",
                  description: "Pessoa que deseja convidar",
                  type: 6,
                  required: true
                }
              ]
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
      interaction.type === 3 &&
      interaction.data?.custom_id === "abrir-form-criar-call-v1"
    ) {
      return Response.json(createModal());
    }

    if (
      interaction.type === 2 &&
      interaction.data?.name === "criar-call"
    ) {
      return Response.json(createModal());
    }

    if (
      interaction.type === 2 &&
      interaction.data?.name === "convidar-call"
    ) {
      return handleInviteCall(env, interaction, ctx);
    }

    if (
      interaction.type === 5 &&
      interaction.data?.custom_id === "criar-call-enviar-v1"
    ) {
      return handleCreateCall(env, interaction, ctx);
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
