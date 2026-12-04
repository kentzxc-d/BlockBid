const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const path = require('path');
const request = require('supertest');

const mockGenerateText = jest.fn();
const mockGenerateObject = jest.fn();

jest.mock('@ai-sdk/google', () => ({
  google: jest.fn((model) => ({ provider: 'mock-google', model })),
}));

jest.mock('ai', () => ({
  generateText: (...args) => mockGenerateText(...args),
  generateObject: (...args) => mockGenerateObject(...args),
}));

jest.mock('@privy-io/server-auth', () => {
  return {
    PrivyClient: jest.fn().mockImplementation(() => ({
      verifyAuthToken: jest.fn(async (token) => {
        if (token === 'token-req-001') return { userId: 'did:privy:req-001', role: 'requestor' };
        if (token === 'token-req-002') return { userId: 'did:privy:req-002', role: 'requestor' };
        if (token === 'token-sup-001') return { userId: 'did:privy:sup-001', role: 'supplier' };
        if (token === 'token-admin-001') return { userId: 'did:privy:admin-001', role: 'admin' };
        throw new Error('Invalid or expired token');
      }),
    })),
  };
});

let serverHandle;
let fakeServerUrl;
let app;

function startFakeSupabaseChild() {
  return new Promise((resolve, reject) => {
    const helperFileUrl = pathToFileURL(
      path.resolve(__dirname, '../../tests/helpers/fake-supabase-server.mjs')
    ).href;

    const script = `
      import('${helperFileUrl}').then(async ({ startFakeSupabaseServer }) => {
        const s = await startFakeSupabaseServer({ port: 0 });
        console.log('BLOCKBID_READY ' + s.port);
        process.on('message', async (msg) => {
          if (msg === 'STOP') {
            await s.close();
            process.exit(0);
          }
        });
      }).catch((err) => {
        console.error('Child server startup error:', err);
        process.exit(1);
      });
    `;

    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      stdio: ['pipe', 'pipe', 'inherit', 'ipc'],
      windowsHide: true,
    });

    let settled = false;
    let output = '';

    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const match = output.match(/BLOCKBID_READY\s+(\d+)/);
      if (match && !settled) {
        settled = true;
        const port = Number(match[1]);
        resolve({
          child,
          port,
          url: `http://127.0.0.1:${port}`,
          stop: () =>
            new Promise((res) => {
              child.on('exit', () => res());
              try {
                child.send('STOP');
              } catch {
                child.kill();
              }
              setTimeout(() => {
                try {
                  child.kill('SIGKILL');
                } catch {}
                res();
              }, 2000).unref();
            }),
        });
      }
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.on('exit', (code) => {
      if (!settled) {
        settled = true;
        reject(new Error(`Fake Supabase child exited with code ${code}`));
      }
    });
  });
}

beforeAll(async () => {
  serverHandle = await startFakeSupabaseChild();
  fakeServerUrl = serverHandle.url;

  process.env.NEXT_PUBLIC_SUPABASE_URL = fakeServerUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  process.env.SUPABASE_SECRET_KEY = 'test-service-role-key';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key';
  process.env.NEXT_PUBLIC_PRIVY_APP_ID = 'test-privy-app-id';
  process.env.PRIVY_APP_SECRET = 'test-privy-app-secret';
  process.env.PRIVY_APP_ID = 'test-privy-app-id';

  app = require('../server');
}, 15000);

afterAll(async () => {
  if (serverHandle) {
    await serverHandle.stop();
  }
});

beforeEach(async () => {
  jest.clearAllMocks();
  const res = await fetch(`${fakeServerUrl}/__control/reset`, { method: 'POST' });
  expect(res.ok).toBe(true);
});

describe('Security: Express Server & AI Bid Evaluation Hardening', () => {
  const BID_002 = '00000000-0000-4000-8000-000000000202';
  const BID_005 = '00000000-0000-4000-8000-000000000205';

  it('disables x-powered-by header and restricts CORS to allowed origins', async () => {
    const okRes = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:3000');

    expect(okRes.statusCode).toBe(200);
    expect(okRes.headers['x-powered-by']).toBeUndefined();
    expect(okRes.headers['access-control-allow-origin']).toBe('http://localhost:3000');

    const blockedRes = await request(app)
      .get('/health')
      .set('Origin', 'https://evil.example');

    expect(blockedRes.statusCode).not.toBe(200);
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects suppliers and banned users with 403 on POST /api/evaluate-bids', async () => {
    const supRes = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-sup-001')
      .send({
        criteria: [{ name: 'Price', weight: 100 }],
        bids: [{ id: BID_002, amount: 2420000 }],
        procurementDetails: { title: 'Test', description: 'Test', budget: 2500000 },
      });

    expect(supRes.statusCode).toBe(403);

    // Ban REQ-001 in fake Supabase
    const banRes = await fetch(
      `${fakeServerUrl}/rest/v1/profiles?id=eq.${encodeURIComponent('did:privy:req-001')}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'banned' }),
      }
    );
    expect(banRes.ok).toBe(true);

    const bannedEvalRes = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        criteria: [{ name: 'Price', weight: 100 }],
        bids: [{ id: BID_002, amount: 2420000 }],
        procurementDetails: { title: 'Test', description: 'Test', budget: 2500000 },
      });

    expect(bannedEvalRes.statusCode).toBe(403);
  });

  it('blocks cross-requestor IDOR ownership bypass on POST /api/evaluate-bids with 403', async () => {
    const res = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-002')
      .send({
        criteria: [{ name: 'Price', weight: 100 }],
        bids: [{ id: BID_002, amount: 2420000 }],
        procurementDetails: { title: 'Test', description: 'Test', budget: 2500000 },
      });

    expect(res.statusCode).toBe(403);
  });

  it('clamps out-of-range LLM scores, filters unauthorized bidIds, and sanitizes 500 errors', async () => {
    mockGenerateObject.mockResolvedValueOnce({
      object: {
        evaluations: [
          {
            bidId: BID_002,
            scores: [
              {
                criterionName: 'Price',
                scoreAchieved: 999,
                maxWeight: 40,
                reasoning: 'Injected 999 points.',
              },
            ],
            totalScore: 999,
            aiSummary: 'Injected summary.',
          },
          {
            bidId: BID_005,
            scores: [
              {
                criterionName: 'Price',
                scoreAchieved: 0,
                maxWeight: 40,
                reasoning: 'Unauthorized bid.',
              },
            ],
            totalScore: 0,
            aiSummary: 'Should be filtered out.',
          },
        ],
      },
    });

    const res = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        criteria: [{ name: 'Price', weight: 40 }],
        bids: [{ id: BID_002, amount: 2420000 }],
        procurementDetails: { title: 'Server', description: 'Servers', budget: 2500000 },
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.evaluations).toHaveLength(1);
    expect(res.body.evaluations[0].bidId).toBe(BID_002);
    expect(res.body.evaluations[0].scores[0].scoreAchieved).toBe(40);
    expect(res.body.evaluations[0].totalScore).toBe(40);

    // BID-005 must remain untouched (ai_score: 92)
    const bid5Res = await fetch(`${fakeServerUrl}/rest/v1/bids?id=eq.${BID_005}`);
    const bid5Rows = await bid5Res.json();
    expect(bid5Rows[0].ai_score).toBe(92);

    // Sanitized 500 error
    mockGenerateObject.mockRejectedValueOnce(new Error('INTERNAL_DB_SECRET_LEAK_XYZ'));
    const errRes = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        criteria: [{ name: 'Price', weight: 40 }],
        bids: [{ id: BID_002, amount: 2420000 }],
        procurementDetails: { title: 'Server', description: 'Servers', budget: 2500000 },
      });

    expect(errRes.statusCode).toBe(500);
    expect(errRes.body.error).toBe('Failed to evaluate bids.');
    expect(JSON.stringify(errRes.body)).not.toContain('INTERNAL_DB_SECRET_LEAK_XYZ');
  });

  it('deduplicates criteria, strips fabricated criteria, caps totalScore at totalCriteriaWeight, and rejects non-string bid IDs', async () => {
    const badIdRes = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        criteria: [{ name: 'Price', weight: 40 }],
        bids: [{ id: 12345, amount: 2420000 }],
        procurementDetails: { title: 'Server', description: 'Servers', budget: 2500000 },
      });

    expect(badIdRes.statusCode).toBe(400);

    mockGenerateObject.mockResolvedValueOnce({
      object: {
        evaluations: [
          {
            bidId: BID_002,
            scores: [
              {
                criterionName: 'Price',
                scoreAchieved: 40,
                maxWeight: 40,
                reasoning: 'First Price score.',
              },
              {
                criterionName: 'PRICE',
                scoreAchieved: 40,
                maxWeight: 40,
                reasoning: 'Duplicate Price score.',
              },
              {
                criterionName: 'Bonus',
                scoreAchieved: 100,
                maxWeight: 100,
                reasoning: 'Fabricated Bonus criterion.',
              },
            ],
            totalScore: 180,
            aiSummary: 'Injected summary.',
          },
        ],
      },
    });

    const res = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        criteria: [{ name: 'Price', weight: 40 }],
        bids: [{ id: BID_002, amount: 2420000 }],
        procurementDetails: { title: 'Server', description: 'Servers', budget: 2500000 },
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.evaluations).toHaveLength(1);
    expect(res.body.evaluations[0].scores).toHaveLength(1);
    expect(res.body.evaluations[0].scores[0].criterionName).toBe('Price');
    expect(res.body.evaluations[0].totalScore).toBe(40);
  });
});
