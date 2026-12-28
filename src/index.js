
const DISCORD_PUBLIC_KEY = "8d94e372ac3e80ab90817a3cb6223405bdfa70cb3594b129d8d29ffbe24410b8";
const APPLICATION_ID = "1586920493578068072";
const GUILD_ID = "1586479809331204232";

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Registro protegido do comando
    if (url.pathname === "/register") {
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }

      let data;

      try {
        data = await request.json();
      } catch {
        return Response.json({ error: "JSON inválido." }, { status: 400 });
      }

      if (!env.REGISTER_SECRET || data.secret !== env.REGISTER_SECRET) {
        return Response.json({ error: "Não autorizado." }, { status: 401 });
      }

      if (!env.DISCORD_BOT_TOKEN) {
        return Response.json({ error: "Token do bot não configurado." }, { status: 500 });
      }

      const response = await fetch(
        `https://discord.com/api/v10/applications/${APPLICATION_ID}/guilds/${GUILD_ID}/commands`,
        {
          method: "PUT",
          headers: {
            "Authorization": `Bot ${env.DISCORD_BOT_TOKEN}`,
            "Content-Type": "application/json"
          },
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

      return Response.json(result, { status: response.status });
    }

    if (request.method !== "POST") {
      return new Response("TexugoBR Calls online.", { status: 200 });
    }

    const body = await request.text();

    if (!(await verifyDiscordRequest(request, body))) {
      return new Response("Invalid request signature.", { status: 401 });
    }

    let interaction;

    try {
      interaction = JSON.parse(body);
    } catch {
      return new Response("Invalid JSON.", { status: 400 });
    }

    if (interaction.type === 1) {
      return Response.json({ type: 1 });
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
      const nome = getModalValue(interaction.data.components, "call_name");
      const limite = getModalValue(interaction.data.components, "call_limit");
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

      return Response.json({
        type: 4,
        data: {
          content:
            `**Dados recebidos!**\n` +
            `**Nome:** ${nome}\n` +
            `**Limite:** ${limite === "0" ? "Sem limite" : `${limite} participantes`}`,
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
