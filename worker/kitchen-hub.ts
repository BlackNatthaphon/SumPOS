import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

export type KitchenEvent =
  | { type: "orders"; orderId?: string }
  | { type: "items"; orderId: string }
  // what the customer-facing screen shows (sent by the POS device driving it)
  | { type: "display"; state: unknown };

/**
 * One instance per tenant branch. POS/KDS screens hold a WebSocket here and refetch
 * over REST when an event arrives. Uses hibernation so idle sockets cost nothing.
 */
export class KitchenHub extends DurableObject<Env> {
  async fetch(request: Request) {
    if (request.headers.get("upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async broadcast(event: KitchenEvent) {
    const msg = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(msg);
      } catch {
        // socket already closing
      }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") ws.send("pong");
  }

  async webSocketClose(ws: WebSocket, code: number) {
    ws.close(code, "closed");
  }
}

export function kitchenStub(env: Env, tenantId: string, branchId: string) {
  return env.KITCHEN.get(env.KITCHEN.idFromName(`${tenantId}:${branchId}`));
}
