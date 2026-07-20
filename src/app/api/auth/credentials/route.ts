import { accountCredentials, currentUser, revokeAccountCredential } from "@/lib/auth-store";

export const runtime="nodejs";
const headers={"Cache-Control":"no-store"};

export async function GET(request:Request){
  const user=currentUser(request);
  if(!user)return Response.json({error:"Unauthorized",errorCode:"UNAUTHORIZED"},{status:401,headers});
  try{return Response.json({credentials:accountCredentials(request,user.id)},{headers});}
  catch{return Response.json({error:"Forbidden",errorCode:"FORBIDDEN"},{status:403,headers});}
}

export async function DELETE(request:Request){
  const user=currentUser(request);
  if(!user)return Response.json({error:"Unauthorized",errorCode:"UNAUTHORIZED"},{status:401,headers});
  let input:unknown;try{input=await request.json();}catch{return Response.json({error:"Invalid input",errorCode:"INVALID_INPUT"},{status:400,headers});}
  if(!input||typeof input!=="object"||Array.isArray(input))return Response.json({error:"Invalid input",errorCode:"INVALID_INPUT"},{status:400,headers});
  const {credentialId,all}=input as Record<string,unknown>;
  if(all!==true&&(typeof credentialId!=="string"||!credentialId||credentialId.length>200)||all===true&&credentialId!==undefined)return Response.json({error:"Invalid input",errorCode:"INVALID_INPUT"},{status:400,headers});
  try{
    const changed=revokeAccountCredential(request,user.id,typeof credentialId==="string"?credentialId:"",all===true);
    return changed?new Response(null,{status:204,headers}):Response.json({error:"Credential not found",errorCode:"NOT_FOUND"},{status:404,headers});
  }catch{return Response.json({error:"Forbidden",errorCode:"FORBIDDEN"},{status:403,headers});}
}
