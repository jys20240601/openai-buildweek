import { randomBytes,randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname,resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { POST_CATEGORIES,POST_DIFFICULTIES,type Post,type PostCategory,type PostDifficulty } from "@/lib/data";

type Value=string|number|bigint|Uint8Array|null;type Row=Record<string,Value>;
export type PostOwner={id:string;login:string;displayName:string};
export type DraftInput={title:string;goal:string;currentResult:string;stuckPoint:string;neededHelp:string;doneWhen:string;license?:string;category?:PostCategory;difficulty?:PostDifficulty};
let database:DatabaseSync|undefined;
const str=(value:Value|undefined)=>value==null?"":String(value);

function db(){
  if(database)return database;
  const path=resolve(/*turbopackIgnore: true*/process.env.OPENCOLLAB_DB_PATH||".data/opencollab.sqlite");mkdirSync(dirname(path),{recursive:true});database=new DatabaseSync(path);
  database.exec(`PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS community_posts(
      id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,owner_user_id TEXT NOT NULL,owner_login TEXT NOT NULL,owner_name TEXT NOT NULL,
      title TEXT NOT NULL,summary TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',stars INTEGER NOT NULL DEFAULT 0,
      roles_json TEXT NOT NULL,license TEXT NOT NULL,outline_json TEXT NOT NULL,created_at TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '소프트웨어 개발',difficulty TEXT NOT NULL DEFAULT '어려움');
    CREATE INDEX IF NOT EXISTS idx_community_posts_created ON community_posts(created_at DESC);
    CREATE TABLE IF NOT EXISTS post_drafts(
      id TEXT PRIMARY KEY,owner_user_id TEXT NOT NULL,title TEXT NOT NULL,goal TEXT NOT NULL,current_result TEXT NOT NULL,
      stuck_point TEXT NOT NULL,needed_help TEXT NOT NULL,done_when TEXT NOT NULL,license TEXT NOT NULL,
      created_at TEXT NOT NULL,expires_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_post_drafts_owner ON post_drafts(owner_user_id,created_at DESC);`);
  const columns=new Set((database.prepare("PRAGMA table_info(community_posts)").all() as Row[]).map(row=>str(row.name)));
  if(!columns.has("category"))database.exec("ALTER TABLE community_posts ADD COLUMN category TEXT NOT NULL DEFAULT '소프트웨어 개발'");
  if(!columns.has("difficulty"))database.exec("ALTER TABLE community_posts ADD COLUMN difficulty TEXT NOT NULL DEFAULT '어려움'");
  return database;
}

const parse=<T>(value:Value|undefined,fallback:T):T=>{try{return JSON.parse(str(value)) as T;}catch{return fallback;}};
function view(row:Row):Post{return{slug:str(row.slug),title:str(row.title),summary:str(row.summary),status:str(row.status) as Post["status"],stars:Number(row.stars),roles:parse(row.roles_json,["AI 협업"]),category:(POST_CATEGORIES.includes(str(row.category) as PostCategory)?str(row.category):"소프트웨어 개발") as PostCategory,difficulty:(POST_DIFFICULTIES.includes(str(row.difficulty) as PostDifficulty)?str(row.difficulty):"어려움") as PostDifficulty,license:str(row.license),outline:parse(row.outline_json,[]),ownerId:str(row.owner_user_id),ownerLogin:str(row.owner_login),ownerName:str(row.owner_name),createdAt:str(row.created_at)};}
export const listCommunityPosts=()=>(db().prepare("SELECT * FROM community_posts ORDER BY created_at DESC").all() as Row[]).map(view);
export const listCommunityPostsByOwner=(ownerId:string)=>(db().prepare("SELECT * FROM community_posts WHERE owner_user_id=? ORDER BY created_at DESC").all(ownerId) as Row[]).map(view);
export const findCommunityPost=(slug:string)=>{const row=db().prepare("SELECT * FROM community_posts WHERE slug=?").get(slug) as Row|undefined;return row?view(row):undefined;};

function checked(input:DraftInput){
  const fields=[input.title,input.goal,input.currentResult,input.stuckPoint,input.neededHelp,input.doneWhen];
  if(fields.some(value=>typeof value!=="string"||!value.trim())||input.title.length>160||fields.slice(1).some(value=>value.length>6000))throw new Error("INVALID_POST");
  const license=["CC-BY-4.0","MIT","Apache-2.0"].includes(input.license||"")?input.license!:"CC-BY-4.0";
  const category=POST_CATEGORIES.includes(input.category as PostCategory)?input.category!:"소프트웨어 개발",difficulty=POST_DIFFICULTIES.includes(input.difficulty as PostDifficulty)?input.difficulty!:"어려움";
  return{title:input.title.trim(),goal:input.goal.trim(),currentResult:input.currentResult.trim(),stuckPoint:input.stuckPoint.trim(),neededHelp:input.neededHelp.trim(),doneWhen:input.doneWhen.trim(),license,category,difficulty};
}

export function createCommunityPost(owner:PostOwner,input:DraftInput){
  const data=checked(input),id=randomUUID(),slug=`quest-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`,createdAt=new Date().toISOString();
  const outline=[{id:"goal",title:"목표",body:data.goal,weight:15},{id:"current-result",title:"현재 결과",body:data.currentResult,weight:20},{id:"stuck-point",title:"막힌 지점",body:data.stuckPoint,weight:30},{id:"needed-help",title:"필요한 도움",body:data.neededHelp,weight:20},{id:"done-when",title:"완료 조건",body:data.doneWhen,weight:15}];
  db().prepare("INSERT INTO community_posts(id,slug,owner_user_id,owner_login,owner_name,title,summary,roles_json,license,outline_json,created_at,category,difficulty) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id,slug,owner.id,owner.login,owner.displayName,data.title,data.stuckPoint.slice(0,500),JSON.stringify(["AI 협업",data.category,data.difficulty]),data.license,JSON.stringify(outline),createdAt,data.category,data.difficulty);
  return findCommunityPost(slug)!;
}

export function createPostDraft(ownerId:string,input:DraftInput){
  const data=checked(input),id=randomUUID(),createdAt=new Date(),expiresAt=new Date(createdAt.getTime()+24*60*60*1000);
  db().prepare("INSERT INTO post_drafts(id,owner_user_id,title,goal,current_result,stuck_point,needed_help,done_when,license,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run(id,ownerId,data.title,data.goal,data.currentResult,data.stuckPoint,data.neededHelp,data.doneWhen,data.license,createdAt.toISOString(),expiresAt.toISOString());
  return{id,previewUrl:`/posts/new?draft=${id}`,expiresAt:expiresAt.toISOString()};
}

export function getPostDraft(ownerId:string,id:string){
  const row=db().prepare("SELECT * FROM post_drafts WHERE id=? AND owner_user_id=? AND expires_at>?").get(id,ownerId,new Date().toISOString()) as Row|undefined;
  return row?{id:str(row.id),title:str(row.title),goal:str(row.goal),currentResult:str(row.current_result),stuckPoint:str(row.stuck_point),neededHelp:str(row.needed_help),doneWhen:str(row.done_when),license:str(row.license)}:undefined;
}
