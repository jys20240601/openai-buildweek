import { authorize,fail } from "@/app/api/rooms/_shared";
import { listAuditEvents } from "@/lib/audit-store";

export const runtime="nodejs";

export async function GET(request:Request,{params}:{params:Promise<{code:string}>}){
  const {code}=await params,auth=authorize(request,code,"audit.read");
  if(auth instanceof Response)return auth;
  const query=new URL(request.url).searchParams;
  const limitValue=query.get("limit"),cursor=query.get("cursor")||undefined;
  const limit=limitValue===null?50:Number(limitValue);
  if(!Number.isInteger(limit)||limit<1||limit>100||cursor!==undefined&&!/^\d+$/.test(cursor))return fail("Invalid input",400);
  try{return Response.json(listAuditEvents(auth.roomId,{limit,cursor}),{headers:{"Cache-Control":"no-store"}});}catch{return fail("Invalid input",400);}
}
