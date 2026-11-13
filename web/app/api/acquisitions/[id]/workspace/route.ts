import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { verifyUser } from "@/lib/auth";

export const dynamic = 'force-dynamic';

async function loadAuthorizedWorkspaceProject(req: Request, projectId: string, supabase: any) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return { errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const { data: project, error: projError } = await supabase
    .from('projects')
    .select('*')
    .eq('id', projectId)
    .single();

  if (projError || !project) {
    return { errorResponse: NextResponse.json({ error: "Project not found" }, { status: 404 }) };
  }

  const isRequestor = project.requestor_id === verifiedUserId;
  const isAwardedSupplier = Boolean(project.awarded_supplier_id) && project.awarded_supplier_id === verifiedUserId;

  if (!isRequestor && !isAwardedSupplier) {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: Only the requestor and awarded supplier can access this workspace" },
        { status: 403 }
      ),
    };
  }

  return { verifiedUserId, project };
}

export async function GET(
  req: Request,
  props: { params: Promise<{ id: string }> }
) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const params = await props.params;
    const projectId = params.id;

    const auth = await loadAuthorizedWorkspaceProject(req, projectId, supabase);
    if (auth.errorResponse) return auth.errorResponse;
    const { project } = auth;
    
    // Get Contact Info for Requestor and Supplier
    const { data: profiles, error: profError } = await supabase
      .from('profiles')
      .select('*')
      .in('id', [project.requestor_id, project.awarded_supplier_id].filter(Boolean));
      
    if (profError) throw profError;
    
    const requestorProfile = profiles.find(p => p.id === project.requestor_id);
    const supplierProfile = profiles.find(p => p.id === project.awarded_supplier_id);
    
    // The requestor's contact info for this project is saved in the projects table
    if (requestorProfile && project) {
      requestorProfile.contact_name = project.contact_name || requestorProfile.contact_name;
      requestorProfile.contact_number = project.contact_number || requestorProfile.contact_number;
      requestorProfile.location = project.location || requestorProfile.location;
    }
    
    // Get Messages
    const { data: messages, error: msgError } = await supabase
      .from('workspace_messages')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: true });
      
    if (msgError) throw msgError;
    
    return NextResponse.json({
      success: true,
      project,
      requestorProfile,
      supplierProfile,
      messages
    });
  } catch (err: any) {
    console.error("Workspace GET error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  props: { params: Promise<{ id: string }> }
) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const params = await props.params;
    const projectId = params.id;

    const auth = await loadAuthorizedWorkspaceProject(req, projectId, supabase);
    if (auth.errorResponse) return auth.errorResponse;
    const { verifiedUserId, project } = auth;

    if (project.status === 'closed') {
      return NextResponse.json({ error: "Conflict: Contract workspace is closed" }, { status: 409 });
    }

    const { sender_id, content } = await req.json();
    
    if (!sender_id || !content) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }

    if (String(content).toUpperCase().includes('[SYSTEM_')) {
      return NextResponse.json({ error: "Reserved system message prefix is not allowed" }, { status: 400 });
    }

    if (sender_id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot send messages as another user" }, { status: 403 });
    }
    
    // Insert Message
    const { data, error } = await supabase
      .from('workspace_messages')
      .insert({
        project_id: projectId,
        sender_id,
        content
      })
      .select()
      .single();
      
    if (error) throw error;
    
    // (Optional) We could insert a Notification here for the other party
    // For brevity, we are just inserting the message for now
    
    return NextResponse.json({ success: true, message: data });
  } catch (err: any) {
    console.error("Workspace POST error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
