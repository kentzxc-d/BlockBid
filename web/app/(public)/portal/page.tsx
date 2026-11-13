import { createClient } from "@supabase/supabase-js";
import PortalClient from "./PortalClient";

export const dynamic = "force-dynamic";

async function getAwardedAcquisitions() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "dummy_url";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "dummy_key_for_build";
  const supabase = createClient(supabaseUrl, supabaseKey);

  const { data: projects, error } = await supabase
    .from("projects")
    .select(`
      id,
      requestor_id,
      title,
      description,
      status,
      created_at,
      awarded_at,
      closed_at,
      awarded_supplier_id,
      location,
      contact_name,
      budget,
      tx_hash,
      settlement_tx_hash
    `)
    .in("status", ["awarded", "closed"])
    .order("awarded_at", { ascending: false });

  if (error || !projects || projects.length === 0) {
    if (error) console.error("Error fetching portal data:", error);
    return [];
  }

  const projectIds = projects.map((p: any) => p.id);

  const [criteriaRes, bidsRes, messagesRes] = await Promise.all([
    supabase
      .from("project_criteria")
      .select("id, project_id, name, description, weight_percentage")
      .in("project_id", projectIds),
    supabase
      .from("bids")
      .select("id, project_id, supplier_id, anonymous_alias, status, on_chain_hash, ai_score, ai_reasoning, created_at")
      .in("project_id", projectIds),
    supabase
      .from("workspace_messages")
      .select("id, project_id, sender_id, content, created_at")
      .in("project_id", projectIds)
      .in("content", ["[SYSTEM_SIGNOFF_REQUESTOR]", "[SYSTEM_SIGNOFF_SUPPLIER]", "[SYSTEM_TRANSACTION_COMPLETED]"]),
  ]);

  const profileIdSet = new Set<string>();
  for (const p of projects) {
    if (p.requestor_id) profileIdSet.add(p.requestor_id);
    if (p.awarded_supplier_id) profileIdSet.add(p.awarded_supplier_id);
  }
  const profileIds = Array.from(profileIdSet);
  const profilesRes = profileIds.length > 0
    ? await supabase.from("profiles").select("id, nickname, contact_name, entity_type").in("id", profileIds)
    : { data: [] };

  const profileMap = new Map<string, any>();
  for (const prof of profilesRes.data || []) {
    profileMap.set(prof.id, prof);
  }

  const criteriaByProject = new Map<string, any[]>();
  for (const c of criteriaRes.data || []) {
    const arr = criteriaByProject.get(c.project_id) || [];
    arr.push(c);
    criteriaByProject.set(c.project_id, arr);
  }

  const bidsByProject = new Map<string, any[]>();
  for (const b of bidsRes.data || []) {
    const arr = bidsByProject.get(b.project_id) || [];
    arr.push(b);
    bidsByProject.set(b.project_id, arr);
  }

  const msgsByProject = new Map<string, any[]>();
  for (const m of messagesRes.data || []) {
    const arr = msgsByProject.get(m.project_id) || [];
    arr.push(m);
    msgsByProject.set(m.project_id, arr);
  }

  return projects.map((project: any) => {
    const projBids = bidsByProject.get(project.id) || [];
    const projCriteria = criteriaByProject.get(project.id) || [];
    const projMsgs = msgsByProject.get(project.id) || [];

    const winningBid = projBids.find(
      (b: any) => b.supplier_id === project.awarded_supplier_id || b.status === "won"
    );
    const requestorProfile = project.requestor_id ? profileMap.get(project.requestor_id) : null;
    const winnerProfile = project.awarded_supplier_id ? profileMap.get(project.awarded_supplier_id) : null;

    const reqSignOff = projMsgs.find(
      (m: any) => m.content === "[SYSTEM_SIGNOFF_REQUESTOR]" && m.sender_id === project.requestor_id
    );
    const supSignOff = projMsgs.find(
      (m: any) => m.content === "[SYSTEM_SIGNOFF_SUPPLIER]" && m.sender_id === project.awarded_supplier_id
    );
    const completedMsg = projMsgs.find(
      (m: any) =>
        m.content === "[SYSTEM_TRANSACTION_COMPLETED]" &&
        (m.sender_id === project.requestor_id || m.sender_id === project.awarded_supplier_id)
    );

    const bidHash = winningBid?.on_chain_hash || null;
    const primaryHash = project.settlement_tx_hash || project.tx_hash || bidHash;

    return {
      id: project.id,
      title: project.title,
      description: project.description || "",
      status: project.status,
      created_at: project.created_at,
      awarded_at: project.awarded_at,
      closed_at: project.closed_at || completedMsg?.created_at || null,
      total_price: 0,
      on_chain_hash: primaryHash,
      bid_hash: bidHash,
      tx_hash: project.tx_hash || null,
      settlement_tx_hash: project.settlement_tx_hash || null,
      location: project.location,
      budget: project.budget,
      requestor_name: project.contact_name || requestorProfile?.contact_name || requestorProfile?.nickname || "Requestor",
      winner_name: winnerProfile?.nickname || "Awarded Supplier",
      criteria: projCriteria.map((c: any) => ({
        id: c.id,
        name: c.name,
        weight_percentage: c.weight_percentage,
      })),
      bids: projBids.map((b: any) => ({
        id: b.id,
        anonymous_alias: b.anonymous_alias,
        status: b.status,
        on_chain_hash: b.on_chain_hash,
        ai_score: b.ai_score,
        ai_reasoning: b.ai_reasoning,
        created_at: b.created_at,
        is_winner: b.supplier_id === project.awarded_supplier_id || b.status === "won",
      })),
      sign_offs: {
        requestor_at: reqSignOff?.created_at || null,
        supplier_at: supSignOff?.created_at || null,
      },
    };
  });
}

export default async function TransparencyPortal() {
  const acquisitions = await getAwardedAcquisitions();

  return (
    <div className="min-h-screen bg-background">
      <PortalClient acquisitions={acquisitions} />
    </div>
  );
}
