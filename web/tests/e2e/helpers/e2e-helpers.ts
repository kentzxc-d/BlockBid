import { Page } from "@playwright/test";

export function phpb(amount: string | number): bigint {
  return BigInt(amount) * BigInt("1000000000000000000");
}

export interface PersonaFixture {
  code: string;
  userId: string;
  token: string;
  walletAddress: string;
  email: string;
  role: "admin" | "requestor" | "supplier";
  isVerified: boolean;
}

export const E2E_PERSONAS = {
  ADMIN_001: {
    code: "ADMIN-001",
    userId: "did:privy:admin-001",
    token: "token-admin-001",
    walletAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    email: "admin-001@blockbid.test",
    role: "admin",
    isVerified: true,
  },
  SUP_001: {
    code: "SUP-001",
    userId: "did:privy:sup-001",
    token: "token-sup-001",
    walletAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    email: "sup-001@blockbid.test",
    role: "supplier",
    isVerified: true,
  },
  SUP_002: {
    code: "SUP-002",
    userId: "did:privy:sup-002",
    token: "token-sup-002",
    walletAddress: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    email: "sup-002@blockbid.test",
    role: "supplier",
    isVerified: true,
  },
  SUP_003: {
    code: "SUP-003",
    userId: "did:privy:sup-003",
    token: "token-sup-003",
    walletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    email: "sup-003@blockbid.test",
    role: "supplier",
    isVerified: true,
  },
  SUP_004: {
    code: "SUP-004",
    userId: "did:privy:sup-004",
    token: "token-sup-004",
    walletAddress: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    email: "sup-004@blockbid.test",
    role: "supplier",
    isVerified: true,
  },
  REQ_001: {
    code: "REQ-001",
    userId: "did:privy:req-001",
    token: "token-req-001",
    walletAddress: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
    email: "req-001@blockbid.test",
    role: "requestor",
    isVerified: true,
  },
  SUP_UNVERIFIED_01: {
    code: "SUP-UNVERIFIED-01",
    userId: "did:privy:sup-unverified-01",
    token: "token-sup-unverified",
    walletAddress: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
    email: "sup-unverified-01@blockbid.test",
    role: "supplier",
    isVerified: false,
  },
  REQ_002: {
    code: "REQ-002",
    userId: "did:privy:req-002",
    token: "token-req-002",
    walletAddress: "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
    email: "req-002@blockbid.test",
    role: "requestor",
    isVerified: true,
  },
} as const satisfies Record<string, PersonaFixture>;

export const PRJ_IDS = {
  PRJ_001: "00000000-0000-4000-8000-000000000001", // pending_approval (REQ-001)
  PRJ_002: "00000000-0000-4000-8000-000000000002", // open, 2.5M, has BID-002 (REQ-001)
  PRJ_004: "00000000-0000-4000-8000-000000000004", // pending_approval, 1.5M (REQ-001)
  PRJ_005: "00000000-0000-4000-8000-000000000005", // awarded to SUP-001, has BID-005 (REQ-001)
  PRJ_006: "00000000-0000-4000-8000-000000000006", // open, 8M -> 80k bond (REQ-002)
  PRJ_007: "00000000-0000-4000-8000-000000000007", // open, 5M -> 50k bond (REQ-002)
  PRJ_008: "00000000-0000-4000-8000-000000000008", // open, 4M -> 40k bond (REQ-002)
  PRJ_009: "00000000-0000-4000-8000-000000000009", // open, 3M -> 30k bond (REQ-002)
  PRJ_010: "00000000-0000-4000-8000-000000000010", // open, 2M -> 20k bond (REQ-002)
} as const;

export const BID_IDS = {
  BID_002: "00000000-0000-4000-8000-000000000202",
  BID_005: "00000000-0000-4000-8000-000000000205",
} as const;

export function getHarnessUrls() {
  return {
    rpcUrl: process.env.E2E_RPC_URL || "http://127.0.0.1:8545",
    supabaseUrl: process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321",
    controlUrl: process.env.E2E_CONTROL_URL || "http://127.0.0.1:5001",
    contractAddress: (process.env.E2E_CONTRACT_ADDRESS || "") as `0x${string}`,
    phpbAddress: (process.env.E2E_PHPB_ADDRESS || "") as `0x${string}`,
  };
}

export async function resetHarnessState() {
  const { supabaseUrl, controlUrl } = getHarnessUrls();
  const [sbRes, evmRes] = await Promise.all([
    fetch(`${supabaseUrl}/__control/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
    fetch(`${controlUrl}/__control/evm-reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
  ]);

  if (!sbRes.ok) {
    throw new Error(`Fake Supabase reset failed: ${sbRes.status}`);
  }
  if (!evmRes.ok) {
    throw new Error(`EVM snapshot reset failed: ${evmRes.status}`);
  }
}

export async function setSupabaseFault(fault: {
  table?: string;
  method?: string;
  status?: number;
  message?: string;
  once?: boolean;
} | null) {
  const { supabaseUrl } = getHarnessUrls();
  const res = await fetch(`${supabaseUrl}/__control/fault`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fault: fault ?? {} }),
  });
  if (!res.ok) {
    throw new Error(`Failed to set Supabase fault: ${res.status}`);
  }
}

export async function setAiFault(fault: {
  mode: "none" | "error" | "timeout";
  status?: number;
  error?: string;
  delayMs?: number;
}) {
  const { controlUrl } = getHarnessUrls();
  const res = await fetch(`${controlUrl}/__control/ai-fault`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fault),
  });
  if (!res.ok) {
    throw new Error(`Failed to set AI fault: ${res.status}`);
  }
}

export async function getSupabaseState(): Promise<{
  tables: Record<string, Array<Record<string, any>>>;
  fault: any;
}> {
  const { supabaseUrl } = getHarnessUrls();
  const res = await fetch(`${supabaseUrl}/__control/state`);
  if (!res.ok) {
    throw new Error(`Failed to read Fake Supabase state: ${res.status}`);
  }
  return res.json();
}

export async function seedExtraBid(bid: Record<string, unknown>, values: Array<Record<string, unknown>> = []) {
  const { supabaseUrl } = getHarnessUrls();
  const bidRes = await fetch(`${supabaseUrl}/rest/v1/bids`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(bid),
  });
  if (!bidRes.ok) {
    throw new Error(`Failed to seed bid: ${bidRes.status} ${await bidRes.text()}`);
  }
  if (values.length > 0) {
    const valRes = await fetch(`${supabaseUrl}/rest/v1/bid_values`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (!valRes.ok) {
      throw new Error(`Failed to seed bid_values: ${valRes.status} ${await valRes.text()}`);
    }
  }
}

export async function getPhpbBalanceWei(walletAddress: string): Promise<bigint> {
  const { controlUrl } = getHarnessUrls();
  const res = await fetch(
    `${controlUrl}/__control/phpb-balance?address=${encodeURIComponent(walletAddress)}`
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch PHPB balance: ${res.status}`);
  }
  const data = (await res.json()) as { wei: string };
  return BigInt(data.wei);
}

export async function getLockedBondWei(
  projectId: string,
  supplierAddress: string
): Promise<bigint> {
  const { controlUrl } = getHarnessUrls();
  const res = await fetch(
    `${controlUrl}/__control/locked-bond?projectId=${encodeURIComponent(
      projectId
    )}&address=${encodeURIComponent(supplierAddress)}`
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch locked bond: ${res.status}`);
  }
  const data = (await res.json()) as { wei: string };
  return BigInt(data.wei);
}

export async function commitBidOnChain(params: {
  supplierAddress: string;
  projectId: string;
  bidHash: string;
  bondWei: bigint;
}) {
  const { controlUrl } = getHarnessUrls();
  const res = await fetch(`${controlUrl}/__control/commit-bid`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      supplierAddress: params.supplierAddress,
      projectId: params.projectId,
      bidHash: params.bidHash,
      bondWei: params.bondWei.toString(),
    }),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to commit on-chain bid precondition: ${res.status} ${await res.text()}`
    );
  }
  return res.json();
}

export async function installTestSession(
  page: Page,
  persona: PersonaFixture | null,
  options: { rejectWalletSignatures?: boolean } = {}
) {
  const { rpcUrl } = getHarnessUrls();

  await page.addInitScript(
    (payload: {
      persona: PersonaFixture | null;
      rpcUrl: string;
      rejectWalletSignatures: boolean;
    }) => {
      const win = window as any;
      if (!payload.persona) {
        delete win.__BLOCKBID_TEST_SESSION__;
        window.localStorage.removeItem("blockbid_test_session");
        delete win.ethereum;
        return;
      }

      const session = {
        userId: payload.persona.userId,
        token: payload.persona.token,
        walletAddress: payload.persona.walletAddress,
        email: payload.persona.email,
      };
      win.__BLOCKBID_TEST_SESSION__ = session;
      window.localStorage.setItem("blockbid_test_session", JSON.stringify(session));

      const listeners: Record<string, Array<(...args: any[]) => void>> = {};
      const walletAddr = payload.persona.walletAddress;
      let currentChainId = "0x7a69";

      async function forwardRpc(method: string, params: any[] = []) {
        const res = await fetch(payload.rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: Date.now() + Math.floor(Math.random() * 10000),
            method,
            params,
          }),
        });
        const json = await res.json();
        if (json.error) {
          const err: any = new Error(json.error.message || "JSON-RPC error");
          err.code = json.error.code ?? -32603;
          err.data = json.error.data;
          throw err;
        }
        return json.result;
      }

      win.ethereum = {
        isMetaMask: true,
        selectedAddress: walletAddr,
        get chainId() {
          return currentChainId;
        },
        on(event: string, fn: (...args: any[]) => void) {
          listeners[event] = listeners[event] || [];
          listeners[event].push(fn);
        },
        removeListener(event: string, fn: (...args: any[]) => void) {
          if (!listeners[event]) return;
          listeners[event] = listeners[event].filter((item) => item !== fn);
        },
        async request({ method, params = [] }: { method: string; params?: any[] }) {
          if (method === "eth_accounts" || method === "eth_requestAccounts") {
            return [walletAddr];
          }
          if (method === "eth_chainId") {
            return currentChainId;
          }
          if (method === "net_version") {
            return String(parseInt(currentChainId, 16));
          }
          if (method === "wallet_switchEthereumChain") {
            const nextChainId = params?.[0]?.chainId;
            if (typeof nextChainId === "string" && nextChainId.startsWith("0x")) {
              currentChainId = nextChainId;
            }
            return null;
          }
          if (method === "wallet_addEthereumChain") {
            return null;
          }
          if (
            method === "eth_sendTransaction" ||
            method === "personal_sign" ||
            method === "eth_signTypedData_v4"
          ) {
            if (payload.rejectWalletSignatures) {
              const rejectErr: any = new Error(
                "MetaMask Tx Signature: User denied transaction signature."
              );
              rejectErr.code = 4001;
              throw rejectErr;
            }
            if (method === "eth_sendTransaction") {
              const { chainId: _ignored, ...rest } = params[0] || {};
              const tx = { ...rest, from: rest.from || walletAddr };
              return forwardRpc("eth_sendTransaction", [tx]);
            }
            return forwardRpc(method, params);
          }
          return forwardRpc(method, params);
        },
      };
    },
    {
      persona,
      rpcUrl,
      rejectWalletSignatures: Boolean(options.rejectWalletSignatures),
    }
  );
}
