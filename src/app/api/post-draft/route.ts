const gone=()=>Response.json({error:"이전 데모 API는 종료됐습니다. 로그인 후 /posts/import의 계정 MCP를 사용하세요."},{status:410,headers:{"Cache-Control":"no-store"}});
export { gone as GET,gone as POST };
