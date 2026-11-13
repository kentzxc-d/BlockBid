"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export interface TestPrivySession {
  userId: string;
  token: string;
  walletAddress?: string;
  email?: string;
}

interface TestPrivyUser {
  id: string;
  wallet?: { address: string };
  email?: { address: string };
  linkedAccounts: Array<{ type: string; address?: string }>;
}

interface TestWallet {
  address: string;
  walletClientType: string;
  chainId: string;
  switchChain: (chainId: number) => Promise<void>;
  getEthereumProvider: () => Promise<any>;
}

interface TestPrivyContextValue {
  ready: boolean;
  authenticated: boolean;
  user: TestPrivyUser | null;
  wallets: TestWallet[];
  getAccessToken: () => Promise<string | null>;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  exportWallet: () => Promise<void>;
}

const SESSION_STORAGE_KEY = "blockbid_test_session";
const SESSION_CHANGE_EVENT = "blockbid:test-session-change";

function assertTestAuthEnabled() {
  if (process.env.NEXT_PUBLIC_TEST_AUTH !== "true") {
    throw new Error(
      "test-privy-react-auth shim is strictly gated behind NEXT_PUBLIC_TEST_AUTH=true"
    );
  }
}

function readWindowSession(): TestPrivySession | null {
  if (typeof window === "undefined") {
    return null;
  }

  const win = window as any;
  if (win.__BLOCKBID_TEST_SESSION__) {
    return win.__BLOCKBID_TEST_SESSION__ as TestPrivySession;
  }

  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.userId === "string" && typeof parsed.token === "string") {
      return parsed as TestPrivySession;
    }
  } catch {
    return null;
  }
  return null;
}

function buildPrivyUser(session: TestPrivySession | null): TestPrivyUser | null {
  if (!session) return null;
  const emailAddress =
    session.email ||
    `${session.userId.replace(/^did:privy:/, "")}@blockbid.test`;
  const linkedAccounts: Array<{ type: string; address?: string }> = [
    { type: "email", address: emailAddress },
  ];
  if (session.walletAddress) {
    linkedAccounts.push({ type: "wallet", address: session.walletAddress });
  }
  return {
    id: session.userId,
    wallet: session.walletAddress ? { address: session.walletAddress } : undefined,
    email: { address: emailAddress },
    linkedAccounts,
  };
}

function buildTestWallets(session: TestPrivySession | null): TestWallet[] {
  if (!session?.walletAddress) return [];
  return [
    {
      address: session.walletAddress,
      walletClientType: "metamask",
      chainId: "eip155:31337",
      switchChain: async (chainId: number) => {
        if (typeof window === "undefined") return;
        const ethereum = (window as any).ethereum;
        if (ethereum?.request) {
          try {
            await ethereum.request({
              method: "wallet_switchEthereumChain",
              params: [{ chainId: `0x${chainId.toString(16)}` }],
            });
          } catch {
            // Test provider handles local chain natively.
          }
        }
      },
      getEthereumProvider: async () => {
        if (typeof window === "undefined" || !(window as any).ethereum) {
          throw new Error("window.ethereum test provider is not configured");
        }
        return (window as any).ethereum;
      },
    },
  ];
}

const TestPrivyContext = createContext<TestPrivyContextValue>({
  ready: false,
  authenticated: false,
  user: null,
  wallets: [],
  getAccessToken: async () => null,
  login: async () => {},
  logout: async () => {},
  exportWallet: async () => {},
});

export function PrivyProvider({
  children,
}: {
  appId?: string;
  config?: Record<string, unknown>;
  children: React.ReactNode;
}) {
  assertTestAuthEnabled();

  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<TestPrivySession | null>(null);

  const syncSession = useCallback(() => {
    setSession(readWindowSession());
    setReady(true);
  }, []);

  useEffect(() => {
    syncSession();

    const win = window as any;
    win.__BLOCKBID_SET_TEST_SESSION__ = (next: TestPrivySession | null) => {
      win.__BLOCKBID_TEST_SESSION__ = next;
      if (next) {
        window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
      } else {
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
      }
      window.dispatchEvent(new Event(SESSION_CHANGE_EVENT));
    };

    window.addEventListener(SESSION_CHANGE_EVENT, syncSession);
    window.addEventListener("storage", syncSession);
    return () => {
      window.removeEventListener(SESSION_CHANGE_EVENT, syncSession);
      window.removeEventListener("storage", syncSession);
    };
  }, [syncSession]);

  const getAccessToken = useCallback(async () => {
    return readWindowSession()?.token ?? session?.token ?? null;
  }, [session]);

  const login = useCallback(async () => {
    const next = readWindowSession();
    setSession(next);
    setReady(true);
  }, []);

  const logout = useCallback(async () => {
    if (typeof window !== "undefined") {
      delete (window as any).__BLOCKBID_TEST_SESSION__;
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      window.dispatchEvent(new Event(SESSION_CHANGE_EVENT));
    }
    setSession(null);
  }, []);

  const exportWallet = useCallback(async () => {}, []);

  const value = useMemo<TestPrivyContextValue>(() => {
    const user = buildPrivyUser(session);
    const wallets = buildTestWallets(session);
    return {
      ready,
      authenticated: Boolean(user),
      user,
      wallets,
      getAccessToken,
      login,
      logout,
      exportWallet,
    };
  }, [ready, session, getAccessToken, login, logout, exportWallet]);

  return (
    <TestPrivyContext.Provider value={value}>
      {children}
    </TestPrivyContext.Provider>
  );
}

export function usePrivy() {
  const ctx = useContext(TestPrivyContext);
  return {
    ready: ctx.ready,
    authenticated: ctx.authenticated,
    user: ctx.user,
    getAccessToken: ctx.getAccessToken,
    login: ctx.login,
    logout: ctx.logout,
    exportWallet: ctx.exportWallet,
  };
}

export function useWallets() {
  const ctx = useContext(TestPrivyContext);
  return {
    ready: ctx.ready,
    wallets: ctx.wallets,
  };
}

export function useLogin(options?: {
  onComplete?: (params: {
    user: TestPrivyUser;
    isNewUser?: boolean;
    wasAlreadyAuthenticated?: boolean;
  }) => void | Promise<void>;
}) {
  const ctx = useContext(TestPrivyContext);

  const login = useCallback(async () => {
    await ctx.login();
    const currentUser = buildPrivyUser(readWindowSession()) ?? ctx.user;
    if (currentUser && options?.onComplete) {
      await options.onComplete({
        user: currentUser,
        isNewUser: false,
        wasAlreadyAuthenticated: ctx.authenticated,
      });
    }
  }, [ctx, options]);

  return { login };
}
