import { subscribeRoomEvents } from "@/lib/room-events";
import { snapshot } from "@/lib/collab-store";
import { listRoomEvents,projectRoomEvent,readRoomEventRange,subscribeCommittedRoomEvents,type RoomEvent } from "@/lib/room-event-store";
import { authorize } from "../../_shared";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params, auth = authorize(request, code);
  if (auth instanceof Response) return auth;
  const query=new URL(request.url).searchParams,queryCursor=query.get("after"),headerCursor=request.headers.get("last-event-id"),rawCursor=headerCursor??queryCursor,after=rawCursor===null?undefined:rawCursor!==""&&Number(rawCursor);
  const viewer={memberId:auth.memberId,role:auth.role};
  const preflight=readRoomEventRange(auth.roomId,{after,limit:200,viewer},()=>snapshot(auth));
  if(preflight.kind==="repair")return Response.json(preflight,{headers:{"Cache-Control":"no-store"}});
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false,cursor=after as number,replaying=true;const pending:RoomEvent[]=[];
      const send = (value: string) => { if (!closed) try { controller.enqueue(encoder.encode(value)); } catch { cleanup(); } };
      const durable=(event:RoomEvent)=>{if(event.sequence<=cursor)return;if(replaying)pending.push(event);else{send(`id: ${event.sequence}\nevent: room\ndata: ${JSON.stringify(projectRoomEvent(event,viewer))}\n\n`);cursor=event.sequence;}};
      const unsubscribeDurable=subscribeCommittedRoomEvents(auth.roomId,durable),unsubscribePresence = subscribeRoomEvents(auth.roomId, (event) => send(`event: presence\ndata: ${JSON.stringify(event)}\n\n`));
      while(true){const batch=listRoomEvents(auth.roomId,{after:cursor,limit:200,viewer});for(const event of batch.events){send(`id: ${event.sequence}\nevent: room\ndata: ${JSON.stringify(event)}\n\n`);cursor=event.sequence;}if(!batch.hasMore)break;}
      replaying=false;for(const event of pending.sort((left,right)=>left.sequence-right.sequence))durable(event);
      const ping = setInterval(() => send(`: ping ${Date.now()}\n\n`), 20_000);
      const onAbort = () => cleanup();
      cleanup = () => { if (closed) return; closed = true; request.signal.removeEventListener("abort",onAbort); clearInterval(ping); unsubscribeDurable();unsubscribePresence();try { controller.close(); } catch {} };
      if(request.signal.aborted)cleanup();else request.signal.addEventListener("abort",onAbort,{once:true});
      send(": connected\n\n");
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" } });
}
