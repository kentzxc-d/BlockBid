// Edge-runtime compatible test auth shim (zero Node built-ins).
// Strictly gated behind NEXT_PUBLIC_TEST_AUTH=true.

interface PersonaRecord {
  userId: string;
  walletAddress: string;
  email: string;
}

const PERSONA_BY_TOKEN: Record<string, PersonaRecord> = {
  "token-admin-001": {
    userId: "did:privy:admin-001",
    walletAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    email: "admin-001@blockbid.test",
  },
  "token-sup-001": {
    userId: "did:privy:sup-001",
    walletAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    email: "sup-001@blockbid.test",
  },
  "token-sup-002": {
    userId: "did:privy:sup-002",
    walletAddress: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    email: "sup-002@blockbid.test",
  },
  "token-sup-003": {
    userId: "did:privy:sup-003",
    walletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    email: "sup-003@blockbid.test",
  },
  "token-sup-004": {
    userId: "did:privy:sup-004",
    walletAddress: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    email: "sup-004@blockbid.test",
  },
  "token-req-001": {
    userId: "did:privy:req-001",
    walletAddress: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
    email: "req-001@blockbid.test",
  },
  "token-sup-unverified": {
    userId: "did:privy:sup-unverified-01",
    walletAddress: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
    email: "sup-unverified-01@blockbid.test",
  },
  "token-sup-unverified-01": {
    userId: "did:privy:sup-unverified-01",
    walletAddress: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
    email: "sup-unverified-01@blockbid.test",
  },
  "token-req-002": {
    userId: "did:privy:req-002",
    walletAddress: "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
    email: "req-002@blockbid.test",
  },
};

const PERSONA_BY_ID: Record<string, PersonaRecord> = Object.values(
  PERSONA_BY_TOKEN
).reduce<Record<string, PersonaRecord>>((acc, item) => {
  acc[item.userId] = item;
  return acc;
}, {});

function assertTestAuthEnabled() {
  if (process.env.NEXT_PUBLIC_TEST_AUTH !== "true") {
    throw new Error(
      "test-privy-server-auth shim is strictly gated behind NEXT_PUBLIC_TEST_AUTH=true"
    );
  }
}

export class PrivyClient {
  readonly appId: string;

  constructor(appId: string, _appSecret?: string) {
    assertTestAuthEnabled();
    this.appId = appId;
  }

  async verifyAuthToken(token: string) {
    assertTestAuthEnabled();
    const record = PERSONA_BY_TOKEN[token];
    if (!record) {
      throw new Error("Invalid test auth token");
    }
    return {
      userId: record.userId,
      appId: this.appId,
      issuer: "privy.io",
      sessionId: `test-session-${record.userId}`,
      issuedAt: Math.floor(Date.now() / 1000),
      expiration: Math.floor(Date.now() / 1000) + 3600,
    };
  }

  async getUser(userId: string) {
    assertTestAuthEnabled();
    const record = PERSONA_BY_ID[userId];
    if (!record) {
      return null;
    }
    return {
      id: record.userId,
      wallet: { address: record.walletAddress },
      email: { address: record.email },
      linkedAccounts: [
        { type: "email", address: record.email },
        { type: "wallet", address: record.walletAddress },
      ],
    };
  }
}
