const [tool,argsArg="{}"] = process.argv.slice(2);
const argsText=(argsArg==="-"?await new Promise(resolve=>{let value="";process.stdin.setEncoding("utf8");process.stdin.on("data",chunk=>value+=chunk);process.stdin.on("end",()=>resolve(value));}):argsArg).replace(/^\uFEFF/,"").trim();
const url=process.env.OPENCOLLAB_MCP_URL||"http://127.0.0.1:3108/api/mcp";
const token=process.env.OPENCOLLAB_ROOM_TOKEN||process.env.OPENCOLLAB_ACCOUNT_TOKEN;
if(!tool||!token)throw new Error("Usage: set OPENCOLLAB_*_TOKEN, then JSON | node scripts/mcp-call.mjs <tool> -");
const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json",accept:"application/json, text/event-stream","mcp-protocol-version":"2025-06-18",authorization:`Bearer ${token}`},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:tool,arguments:JSON.parse(argsText)}})});
const raw=await response.text(),payload=response.headers.get("content-type")?.includes("text/event-stream")?JSON.parse(raw.split("\n").find(line=>line.startsWith("data: "))?.slice(6)||"null"):JSON.parse(raw);
if(!response.ok||payload?.error||payload?.result?.isError)throw new Error(`${response.status} ${raw}`);
console.log(JSON.stringify(payload.result.structuredContent??payload.result,null,2));
