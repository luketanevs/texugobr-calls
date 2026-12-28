const DISCORD_PUBLIC_KEY = "8d94e372ac3e80ab90817a3cb6223405bdfa70cb3594b129d8d29ffbe24410b8";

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

export default {
  async fetch(request) {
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

    return Response.json({
      type: 4,
      data: {
        content: "TexugoBR Calls está conectado.",
        flags: 64
      }
    });
  }
};
