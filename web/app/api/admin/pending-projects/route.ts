import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyUser } from "@/lib/auth";

export const dynamic = 'force-dynamic';


export async function GET(request: Request) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    // Verify admin or ict_head role strictly from verified user identity
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', verifiedUserId)
      .single();

    if (!profile || (profile.role !== 'admin' && profile.role !== 'ict_head')) {
      return NextResponse.json({ error: "Forbidden: Not an admin" }, { status: 403 });
    }

    const { data: projects, error } = await supabase
      .from("projects")
      .select("*")
      .eq("status", "pending_approval")
      .order("created_at", { ascending: false });

    if (error) {
      throw error;
    }

    return NextResponse.json({ success: true, projects }, { status: 200 });

  } catch (err: any) {
    console.error("Admin Pending Projects API Error:", err);
    return NextResponse.json({ error: err.message || "Failed to fetch pending projects" }, { status: 500 });
  }
}
