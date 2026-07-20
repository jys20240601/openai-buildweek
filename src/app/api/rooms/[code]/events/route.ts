import { subscribeRoomEvents } from "@/lib/room-events";
import { authorize } from "../../_shared";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params, auth = authorize(request, code);
  if (auth instanceof Response) return auth;
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (value: string) => { if (!closed) try { controller.enqueue(encoder.encode(value)); } catch { cleanup(); } };
      const unsubscribe = subscribeRoomEvents(auth.roomId, (event) => send(`event: presence\ndata: ${JSON.stringify(event)}\n\n`));
      const ping = setInterval(() => send(`: ping ${Date.now()}\n\n`), 20_000);
      const onAbort = () => cleanup();
      cleanup = () => { if (closed) return; closed = true; request.signal.removeEventListener("abort",onAbort); clearInterval(ping); unsubscribe(); try { controller.close(); } catch {} };
      if(request.signal.aborted)cleanup();else request.signal.addEventListener("abort",onAbort,{once:true});
      send(": connected\n\n");
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" } });
}
