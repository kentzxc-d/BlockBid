export interface AuditLogEntry {
  actor_id: string;
  action: string;
  target_type: string;
  target_id?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Records a security/admin audit entry without crashing the primary request on write failure.
 */
export async function recordAuditLog(supabase: any, entry: AuditLogEntry): Promise<void> {
  try {
    const { error } = await supabase.from("audit_logs").insert({
      actor_id: entry.actor_id,
      action: entry.action,
      target_type: entry.target_type,
      target_id: entry.target_id ?? null,
      metadata: entry.metadata ?? {},
    });
    if (error) {
      console.error("Failed to record audit log:", error);
    }
  } catch (err) {
    console.error("Unexpected audit log error:", err);
  }
}
