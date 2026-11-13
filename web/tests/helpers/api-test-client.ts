import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CANONICAL_IDS, PERSONA_BY_CODE, TEST_PERSONAS } from "../../../tests/helpers/seed-fixtures.mjs";

export { CANONICAL_IDS, PERSONA_BY_CODE, TEST_PERSONAS };

export function createTestSupabaseClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "test-service-role";
  if (!url || !url.startsWith("http://127.0.0.1:")) {
    throw new Error(`Refusing to create test Supabase client with non-local URL: ${url ?? "<empty>"}`);
  }
  return createClient(url, key);
}

export interface FakeServerHandle {
  url: string;
  port: number;
  reset: (nextFixtures?: unknown) => void;
  setFault: (method: string, table: string, fault: { status: number; message?: string; code?: string } | null) => void;
  getTable: (table: string) => Array<Record<string, unknown>>;
  close: () => Promise<void>;
}

const GLOBAL_SERVER_KEY = "__BLOCKBID_TEST_SERVER__";

export function setActiveFakeServer(server: FakeServerHandle | undefined): void {
  (globalThis as Record<string, unknown>)[GLOBAL_SERVER_KEY] = server;
}

export function getActiveFakeServer(): FakeServerHandle {
  const server = (globalThis as Record<string, unknown>)[GLOBAL_SERVER_KEY] as FakeServerHandle | undefined;
  if (!server) {
    throw new Error("Fake Supabase test server is not initialized. Ensure web/tests/setup.ts ran.");
  }
  return server;
}

export function getTable(table: string): Array<Record<string, unknown>> {
  return getActiveFakeServer().getTable(table);
}

export function setFault(
  method: string,
  table: string,
  fault: { status: number; message?: string; code?: string } | null,
): void {
  getActiveFakeServer().setFault(method, table, fault);
}

export interface JsonRequestOptions {
  method?: string;
  token?: string | null;
  body?: unknown;
}

export function buildJsonRequest(urlPath: string, options: JsonRequestOptions = {}): Request {
  const method = options.method ?? "POST";
  const headers = new Headers();
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }

  let bodyString: string | undefined;
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    bodyString = JSON.stringify(options.body);
  }

  return new Request(`http://127.0.0.1:3000${urlPath}`, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : bodyString,
  });
}

export function createRouteContext(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

type RouteHandler<TContext = unknown> = (req: Request, context: TContext) => Promise<Response> | Response;

export async function dispatchRouteMethod<TContext = undefined>(
  routeModule: Record<string, unknown>,
  method: string,
  req: Request,
  context?: TContext,
): Promise<Response> {
  const handler = routeModule[method.toUpperCase()] as RouteHandler<TContext> | undefined;
  if (typeof handler !== "function") {
    return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
      status: 405,
      headers: { "content-type": "application/json" },
    });
  }
  return handler(req, context as TContext);
}
