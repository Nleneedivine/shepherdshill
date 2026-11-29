import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, BarChart3, Clock3, Phone, Users } from "lucide-react";
import { Button, Card } from "@/components/ds";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/follow-up/leadership")({
  ssr: false,
  component: FollowUpLeadershipDashboard,
});

interface WorkerSummary {
  worker_id: string;
  worker_name: string;
  worker_email: string | null;
  open_assignments: number;
  overdue_assignments: number;
  completed_last_30_days: number;
  calls_last_7_days: number;
  latest_call_at: string | null;
}

async function loadSummary(): Promise<WorkerSummary[]> {
  const { data, error } = await supabase.rpc("get_follow_up_leadership_summary" as never);
  if (error) throw error;
  return (data ?? []) as unknown as WorkerSummary[];
}

function FollowUpLeadershipDashboard() {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["follow-up-leadership-summary"],
    queryFn: loadSummary,
  });
  const workers = data ?? [];
  const open = workers.reduce((sum, row) => sum + Number(row.open_assignments || 0), 0);
  const overdue = workers.reduce((sum, row) => sum + Number(row.overdue_assignments || 0), 0);
  const completed = workers.reduce((sum, row) => sum + Number(row.completed_last_30_days || 0), 0);
  const calls = workers.reduce((sum, row) => sum + Number(row.calls_last_7_days || 0), 0);

  return <main className="min-h-screen px-4 py-6" style={{ backgroundColor: "#080c16" }}>
    <div className="max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <a href="/follow-up" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white mb-3"><ArrowLeft size={14} /> Follow-Up Hub</a>
          <h1 className="text-2xl font-bold text-white">Evangelism & Follow-up Leadership</h1>
          <p className="text-sm text-slate-400 mt-1">Team workload, call activity and outstanding follow-up work.</p>
        </div>
        <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>Refresh</Button>
      </div>

      {isLoading ? <p className="text-sm text-slate-400 py-12 text-center">Loading team summary...</p> : null}
      {isError ? <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-4 text-sm text-rose-200"><AlertCircle size={18} className="inline mr-2" />{error instanceof Error && error.message.toLowerCase().includes("unauthorized") ? "This dashboard is available to appointed Evangelism/Follow-up leaders and church administrators." : "Could not load the leadership summary. Please refresh or contact an administrator."}</div> : null}

      {!isLoading && !isError ? <>
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          <Card><div className="text-xs text-slate-400 flex items-center gap-2"><Users size={14} /> Active workers</div><div className="text-2xl font-bold text-white mt-2">{workers.length}</div></Card>
          <Card><div className="text-xs text-slate-400 flex items-center gap-2"><Clock3 size={14} /> Open assignments</div><div className="text-2xl font-bold text-white mt-2">{open}</div></Card>
          <Card><div className="text-xs text-slate-400 flex items-center gap-2"><AlertCircle size={14} /> Overdue assignments</div><div className="text-2xl font-bold text-amber-300 mt-2">{overdue}</div></Card>
          <Card><div className="text-xs text-slate-400 flex items-center gap-2"><Phone size={14} /> Calls in last 7 days</div><div className="text-2xl font-bold text-white mt-2">{calls}</div></Card>
        </section>
        <Card className="mb-5">
          <div className="flex items-center gap-2 mb-3"><BarChart3 size={17} className="text-violet-300" /><h2 className="font-semibold text-white">Worker activity</h2></div>
          {workers.length === 0 ? <p className="text-sm text-slate-400 py-6 text-center">No department workers with linked profiles were found.</p> :
            <div className="divide-y divide-white/10">
              {workers.map((worker) => <div key={worker.worker_id} className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-medium text-white">{worker.worker_name}</p><p className="text-xs text-slate-500">{worker.worker_email || " "}</p></div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div><p className="text-lg font-semibold text-white">{worker.open_assignments}</p><p className="text-[11px] text-slate-500">Open</p></div>
                  <div><p className="text-lg font-semibold text-amber-300">{worker.overdue_assignments}</p><p className="text-[11px] text-slate-500">Overdue</p></div>
                  <div><p className="text-lg font-semibold text-white">{worker.calls_last_7_days}</p><p className="text-[11px] text-slate-500">Calls / 7d</p></div>
                </div>
              </div>)}
            </div>}
        </Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Card><p className="text-xs text-slate-400">Completed assignments · last 30 days</p><p className="text-2xl font-bold text-white mt-2">{completed}</p></Card>
          <Card><p className="text-xs text-slate-400">Call reports · last 7 days</p><p className="text-2xl font-bold text-white mt-2">{calls}</p></Card>
        </div>
      </> : null}
    </div>
  </main>;
}
