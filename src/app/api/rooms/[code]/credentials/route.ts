import { replayRoomCredentialRevocation,roomCredentials, revokeRoomCredential } from "@/lib/collab-store";
import { authorize,caught,writeCommandId } from "@/app/api/rooms/_shared";

export const runtime="nodejs";
type Context={params:Promise<{code:string}>};
const headers={"Cache-Control":"no-store"};

export async function GET(request:Request,{params}:Context){
  const {code}=await params,auth=authorize(request,code,"credential.manage");
  return auth instanceof Response?auth:Response.json({credentials:roomCredentials(auth,request)},{headers});
}

export async function DELETE(request:Request,{params}:Context){
  const {code}=await params;
  let input:unknown;try{input=await request.json();}catch{return Response.json({error:"Invalid input",errorCode:"INVALID_INPUT"},{status:400,headers});}
  if(!input||typeof input!=="object"||Array.isArray(input))return Response.json({error:"Invalid input",errorCode:"INVALID_INPUT"},{status:400,headers});
  const {credentialId,all}=input as Record<string,unknown>;
  if(all!==true&&(typeof credentialId!=="string"||!credentialId||credentialId.length>200)||all===true&&credentialId!==undefined)return Response.json({error:"Invalid input",errorCode:"INVALID_INPUT"},{status:400,headers});
  let commandId:string;try{commandId=writeCommandId(request,input as Record<string,unknown>,undefined,true);}catch{return Response.json({error:"Invalid input",errorCode:"INVALID_INPUT"},{status:400,headers});}
  try{
    const auth=authorize(request,code,"credential.manage");
    if(auth instanceof Response)return replayRoomCredentialRevocation(request,code,typeof credentialId==="string"?credentialId:"",all===true,commandId)?new Response(null,{status:204,headers}):auth;
    const changed=revokeRoomCredential(auth,typeof credentialId==="string"?credentialId:"",all===true,commandId);
    return changed?new Response(null,{status:204,headers}):Response.json({error:"Credential not found",errorCode:"NOT_FOUND"},{status:404,headers});
  }catch(error){return caught(error);}
}
