import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, RefreshCw, ShieldCheck, Clock3 } from "lucide-react";
import { Button, Card } from "@/components/ds";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/member-status-reviews")({ ssr:false, component:MemberStatusReviewsPage });
type Permissions={can_view:boolean;can_leader_review:boolean;can_pastor_review:boolean;can_admin_decide:boolean};
type Review={request_id:string;member_id:string;member_name:string;phone_primary:string|null;reason:string;details:string;status:string;current_membership_status:string;requested_membership_status:string;reported_by_name:string;reported_at:string;leader_name:string|null;leader_reviewed_at:string|null;leader_notes:string|null;pastor_name:string|null;pastor_reviewed_at:string|null;pastor_notes:string|null;admin_name:string|null;admin_decided_at:string|null;admin_decision:string|null;admin_notes:string|null};
const reasonLabel=(v:string)=>({relocation:"Relocated to another town or country",voluntary_departure:"Voluntarily leaving the church",transfer_to_another_church:"Joining another church"} as Record<string,string>)[v]??v;
const statusLabel=(v:string)=>({pending_leader_review:"Awaiting Follow-Up leader",escalated_to_pastors:"Awaiting pastoral review",pending_admin_approval:"Awaiting admin decision",approved:"Approved — membership made inactive",rejected:"Rejected — membership unchanged"} as Record<string,string>)[v]??v.replaceAll("_"," ");
function MemberStatusReviewsPage(){
 const qc=useQueryClient();const [notes,setNotes]=useState<Record<string,string>>({});const [busy,setBusy]=useState<string|null>(null);const [feedback,setFeedback]=useState<string|null>(null);
 const permissions=useQuery({queryKey:["member-status-review-permissions"],queryFn:async()=>{const {data,error}=await supabase.rpc("get_member_status_change_review_permissions" as never);if(error)throw error;return ((data??[]) as unknown as Permissions[])[0]??null;}});
 const reviews=useQuery({queryKey:["member-status-change-requests"],enabled:Boolean(permissions.data?.can_view),queryFn:async()=>{const {data,error}=await supabase.rpc("get_member_status_change_requests" as never,{p_limit:150} as never);if(error)throw error;return (data??[]) as unknown as Review[];}});
 const act=async(id:string,action:string)=>{setBusy(id);setFeedback(null);try{const note=notes[id]?.trim()||null;let error=null;
  if(action==="leader_confirm"||action==="leader_escalate"){const r=await supabase.rpc("review_member_status_change_request" as never,{p_request_id:id,p_decision:action==="leader_confirm"?"confirm":"escalate",p_notes:note} as never);error=r.error;}
  else if(action==="pastor_review"){const r=await supabase.rpc("pastor_review_member_status_change_request" as never,{p_request_id:id,p_notes:note} as never);error=r.error;}
  else{const r=await supabase.rpc("decide_member_status_change_request" as never,{p_request_id:id,p_decision:action==="admin_approve"?"approved":"rejected",p_notes:note} as never);error=r.error;}
  if(error)throw error;setFeedback("Review action saved.");await Promise.all([reviews.refetch(),qc.invalidateQueries({queryKey:["follow-up-queue"]})]);
 }catch(e){setFeedback(e instanceof Error?e.message:"Could not save review action.");}finally{setBusy(null);}};
 if(permissions.isLoading)return <main className="min-h-screen bg-[#080c16] p-6 text-slate-300">Loading review access…</main>;
 if(permissions.error||!permissions.data?.can_view)return <main className="min-h-screen bg-[#080c16] p-6 text-white"><div className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-white/[0.03] p-6"><h1 className="text-xl font-semibold">Access restricted</h1><p className="mt-2 text-sm text-slate-400">Membership-status reviews are available to Follow-Up leaders, appointed pastors and administrators.</p><Link to="/follow-up" className="mt-4 inline-flex text-sm text-violet-300">Return to Follow-Up Hub</Link></div></main>;
 const items=reviews.data??[];
 return <main className="min-h-screen bg-[#080c16] px-4 py-6 text-white"><div className="mx-auto max-w-4xl">
  <Link to="/follow-up" className="mb-4 inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white"><ArrowLeft size={14}/> Follow-Up Hub</Link>
  <div className="mb-6 flex items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Membership-status reviews</h1><p className="mt-1 text-sm text-slate-400">Relocation, voluntary departure and transfer reports. Official status stays active until an admin approves.</p></div><Button variant="secondary" onClick={()=>{void permissions.refetch();void reviews.refetch();}}><RefreshCw size={15}/></Button></div>
  {feedback&&<p role="status" className="mb-4 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-slate-300">{feedback}</p>}
  {reviews.isLoading?<p className="py-12 text-center text-sm text-slate-400">Loading reports…</p>:reviews.error?<p className="py-8 text-sm text-rose-300">Could not load review records: {reviews.error.message}</p>:items.length===0?<Card><div className="py-8 text-center"><ShieldCheck className="mx-auto text-emerald-300" size={26}/><p className="mt-3 font-medium">No membership-status reports to review</p><p className="mt-1 text-xs text-slate-500">New reports from assigned follow-up workers will appear here.</p></div></Card>:<div className="space-y-3">{items.map(item=><Card key={item.request_id}>
   <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold">{item.member_name}</h2><p className="mt-1 text-xs text-slate-400">{item.phone_primary||"No phone recorded"} · Reported by {item.reported_by_name} · {new Date(item.reported_at).toLocaleString()}</p></div><span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs text-amber-200">{statusLabel(item.status)}</span></div>
   <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.025] p-3"><p className="text-sm font-medium">{reasonLabel(item.reason)}</p><p className="mt-2 whitespace-pre-wrap text-sm text-slate-300">{item.details}</p></div>
   <div className="mt-3 grid gap-2 text-xs text-slate-400 sm:grid-cols-2"><p>Current status: <span className="text-white">{item.current_membership_status}</span></p><p>Requested after approval: <span className="text-white">{item.requested_membership_status}</span></p>
    {item.leader_reviewed_at&&<p>Leader review: {item.leader_name||"Leader"} · {new Date(item.leader_reviewed_at).toLocaleString()} · {item.leader_notes||"No note"}</p>}
    {item.pastor_reviewed_at&&<p>Pastoral review: {item.pastor_name||"Pastor"} · {new Date(item.pastor_reviewed_at).toLocaleString()} · {item.pastor_notes}</p>}
    {item.admin_decided_at&&<p className="sm:col-span-2">Admin decision: {item.admin_decision} by {item.admin_name||"Admin"} · {new Date(item.admin_decided_at).toLocaleString()} · {item.admin_notes||"No note"}</p>}
   </div>
   {((item.status==="pending_leader_review"&&permissions.data.can_leader_review)||(item.status==="escalated_to_pastors"&&permissions.data.can_pastor_review)||(item.status==="pending_admin_approval"&&permissions.data.can_admin_decide))&&<div className="mt-3 border-t border-white/10 pt-3">
    <label className="text-xs text-slate-400">{item.status==="escalated_to_pastors"?"Pastoral review note (required)":"Review / decision note (optional)"}<textarea value={notes[item.request_id]??""} onChange={e=>setNotes(v=>({...v,[item.request_id]:e.target.value}))} rows={2} className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white" placeholder="Record confirmation, context or decision reason…"/></label>
    <div className="mt-3 flex flex-wrap gap-2">
     {item.status==="pending_leader_review"&&permissions.data.can_leader_review&&<><Button size="sm" disabled={busy===item.request_id} onClick={()=>void act(item.request_id,"leader_confirm")}>Confirm & send to admin</Button><Button size="sm" variant="secondary" disabled={busy===item.request_id} onClick={()=>void act(item.request_id,"leader_escalate")}>Escalate to pastor</Button></>}
     {item.status==="escalated_to_pastors"&&permissions.data.can_pastor_review&&<Button size="sm" disabled={busy===item.request_id||!(notes[item.request_id]??"").trim()} onClick={()=>void act(item.request_id,"pastor_review")}>Complete pastoral review & send to admin</Button>}
     {item.status==="pending_admin_approval"&&permissions.data.can_admin_decide&&<><Button size="sm" disabled={busy===item.request_id} onClick={()=>void act(item.request_id,"admin_approve")}>Approve status change</Button><Button size="sm" variant="secondary" disabled={busy===item.request_id} onClick={()=>void act(item.request_id,"admin_reject")}>Reject report</Button></>}
    </div>
   </div>}
  </Card>)}</div>}
  <div className="mt-5 flex items-center gap-2 text-xs text-slate-500"><Clock3 size={14}/> Review decisions and notes are retained. Rejected reports do not alter the member record.</div>
 </div></main>;
}
