import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyUser } from "@/lib/auth";

export const dynamic = 'force-dynamic';


export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const resolvedParams = await params;
    const { id } = resolvedParams;
    const verifiedUserId = await verifyUser(request);

    // 1. Fetch project details
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("*")
      .eq("id", id)
      .single();

    if (projectError) {
      if (projectError.code === 'PGRST116') {
        return NextResponse.json({ error: "Project not found" }, { status: 404 });
      }
      throw projectError;
    }

    if (project.status === "pending_approval" || project.status === "rejected") {
      let allowed = false;
      if (verifiedUserId) {
        if (project.requestor_id === verifiedUserId) {
          allowed = true;
        } else {
          const { data: callerProfile, error: profileError } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", verifiedUserId)
            .maybeSingle();

          if (profileError) {
            throw profileError;
          }

          if (callerProfile?.role === "admin" || callerProfile?.role === "ict_head") {
            allowed = true;
          }
        }
      }

      if (!allowed) {
        return NextResponse.json({ error: "Project not found" }, { status: 404 });
      }
    }

    // 2. Fetch project criteria
    const { data: criteria, error: criteriaError } = await supabase
      .from("project_criteria")
      .select("*")
      .eq("project_id", id);

    if (criteriaError) {
      throw criteriaError;
    }

    const sanitizedProject = { ...project };
    if (!verifiedUserId) {
      delete sanitizedProject.contact_name;
      delete sanitizedProject.contact_number;
    }

    // Return combined data
    return NextResponse.json({
      project: {
        ...sanitizedProject,
        criteria: criteria || []
      }
    });

  } catch (err: any) {
    console.error("GET Acquisition API Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
