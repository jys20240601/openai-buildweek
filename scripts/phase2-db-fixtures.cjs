const { existsSync, rmSync } = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { prepareLegacyDatabase } = require("./phase1-db-fixtures.cjs");

const root=path.resolve(__dirname,".."),testRoot=path.resolve(root,"test-results"),runId="phase2-events";
const databasePath=path.resolve(testRoot,`classroom-e2e-${runId}.db`);
const artifactPath=path.resolve(testRoot,`classroom-artifacts-${runId}`);

function assertTestPath(target){
  if(target!==testRoot&&!target.startsWith(`${testRoot}${path.sep}`))throw new Error(`Refusing fixture operation outside test-results: ${target}`);
}
function clean(target){assertTestPath(target);if(existsSync(target))rmSync(target,{recursive:true,force:true});}
function prepare(target=databasePath){
  const resolved=path.resolve(target);assertTestPath(resolved);clean(artifactPath);return prepareLegacyDatabase(resolved);
}
function runTests(extraArgs){
  prepare();
  const npmCli=process.env.npm_execpath||path.resolve(root,"node_modules","npm","bin","npm-cli.js");
  const build=spawnSync(process.execPath,[npmCli,"run","build"],{cwd:root,env:{...process.env,NEXT_DIST_DIR:".next-test"},stdio:"inherit"});
  if(build.status!==0){if(build.error)console.error(build.error);process.exitCode=build.status??1;return;}
  const cli=path.resolve(root,"node_modules","@playwright","test","cli.js");
  const result=spawnSync(process.execPath,[cli,"test","tests/phase2-events.spec.ts","--workers=1","--output=test-results/playwright-phase2-events",...extraArgs],{
    cwd:root,env:{...process.env,CI:"1",NEXT_DIST_DIR:".next-test",OPENCOLLAB_TEST_RUN_ID:runId},stdio:"inherit",
  });
  process.exitCode=result.status??1;
}
if(require.main===module){
  const [command,...args]=process.argv.slice(2);
  if(command==="prepare")console.log(JSON.stringify(prepare(args[0])));
  else if(command==="test")runTests(args);
  else{console.error("Usage: node scripts/phase2-db-fixtures.cjs <prepare|test> [args]");process.exitCode=2;}
}
module.exports={databasePath,prepare,runId};
