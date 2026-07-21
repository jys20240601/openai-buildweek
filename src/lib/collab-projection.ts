import type { TaskState } from "@/lib/collab-store";

export const COMPLETION_GATES = ["required_tasks", "required_artifact", "independent_review", "host_publication"] as const;
export type CompletionGate = typeof COMPLETION_GATES[number];
export type CollaborationProjectionInput = {
  tasks: Array<{ id:string; status:TaskState; requiredWeight:number }>;
  artifacts: Array<{
    id:string;taskId:string|null;
    independentReviewApproved?:boolean;hostPublished?:boolean;
    status?:string;independentlyReviewed?:boolean;
  }>;
  hostPublished:boolean;
};
export type CollaborationProjection = {
  progress:number;
  completionState:"incomplete"|"ready_for_publication"|"complete";
  publicationReady:boolean;
  complete:boolean;
  task:{requiredCount:number;approvedCount:number;requiredWeight:number;approvedWeight:number};
  gates:{tasksApproved:boolean;requiredArtifactApproved:boolean;independentReviewApproved:boolean;hostPublished:boolean};
  unmetGates:CompletionGate[];
};

function canonicalById<T extends {id:string}>(items:T[]) {
  const ordered=[...items].sort((left,right)=>left.id.localeCompare(right.id)||JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const result:T[]=[];
  for(const item of ordered)if(result.at(-1)?.id!==item.id)result.push(item);
  return result;
}

function requiredWeight(value:number) {
  return Number.isSafeInteger(value)&&value>0&&value<=1000?value:1;
}

export function deriveCollaborationProjection(input:CollaborationProjectionInput):CollaborationProjection {
  const tasks=canonicalById(input.tasks),taskIds=new Set(tasks.map((task)=>task.id));
  const artifacts=canonicalById(input.artifacts).filter((artifact)=>!!artifact.taskId&&taskIds.has(artifact.taskId));
  const requiredCount=tasks.length,approvedCount=tasks.filter((task)=>task.status==="approved").length;
  const totalWeight=tasks.reduce((total,task)=>total+requiredWeight(task.requiredWeight),0);
  const approvedWeight=tasks.reduce((total,task)=>total+(task.status==="approved"?requiredWeight(task.requiredWeight):0),0);
  // Exact integer floor division: partial work never rounds up to a completed boundary.
  const progress=totalWeight===0?0:Math.min(100,Math.floor(approvedWeight*100/totalWeight));
  const tasksApproved=requiredCount>0&&approvedWeight===totalWeight;
  const independentlyApproved=(artifact:(typeof artifacts)[number])=>artifact.independentReviewApproved===true||artifact.status==="approved"&&artifact.independentlyReviewed===true;
  const requiredArtifactApproved=artifacts.some(independentlyApproved);
  const independentReviewApproved=requiredArtifactApproved;
  const hostPublished=input.hostPublished===true||artifacts.some((artifact)=>artifact.hostPublished===true);
  const exactReviewedPublication=artifacts.some((artifact)=>independentlyApproved(artifact)&&artifact.hostPublished===true)||input.hostPublished===true&&requiredArtifactApproved;
  const gates={tasksApproved,requiredArtifactApproved,independentReviewApproved,hostPublished};
  const unmetGates=COMPLETION_GATES.filter((gate)=>{
    if(gate==="required_tasks")return !gates.tasksApproved;
    if(gate==="required_artifact")return !gates.requiredArtifactApproved;
    if(gate==="independent_review")return !gates.independentReviewApproved;
    return !gates.hostPublished;
  });
  const publicationReady=tasksApproved&&requiredArtifactApproved&&independentReviewApproved;
  const complete=tasksApproved&&exactReviewedPublication;
  return {
    progress,completionState:complete?"complete":publicationReady?"ready_for_publication":"incomplete",
    publicationReady,complete,
    task:{requiredCount,approvedCount,requiredWeight:totalWeight,approvedWeight},
    gates,unmetGates,
  };
}
