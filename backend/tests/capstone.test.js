const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const path = require('path');
const request = require('supertest');

// Mock external AI SDK modules BEFORE requiring server
const mockGenerateText = jest.fn();
const mockGenerateObject = jest.fn();

jest.mock('@ai-sdk/google', () => ({
  google: jest.fn((model) => ({ provider: 'mock-google', model })),
}));

jest.mock('ai', () => ({
  generateText: (...args) => mockGenerateText(...args),
  generateObject: (...args) => mockGenerateObject(...args),
}));

// Mock PrivyClient to verify offline test tokens without external network calls
jest.mock('@privy-io/server-auth', () => {
  return {
    PrivyClient: jest.fn().mockImplementation(() => ({
      verifyAuthToken: jest.fn(async (token) => {
        if (token === 'token-req-001') {
          return { userId: 'did:privy:req-001', role: 'requestor' };
        }
        if (token === 'token-sup-001') {
          return { userId: 'did:privy:sup-001', role: 'supplier' };
        }
        if (token === 'token-admin-001') {
          return { userId: 'did:privy:admin-001', role: 'admin' };
        }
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
        reject(new Error(`Fake Supabase child process exited prematurely with code ${code}`));
      }
    });
  });
}

beforeAll(async () => {
  serverHandle = await startFakeSupabaseChild();
  fakeServerUrl = serverHandle.url;

  // Strict env isolation: configure offline loopback Supabase and test secrets BEFORE requiring server
  process.env.NEXT_PUBLIC_SUPABASE_URL = fakeServerUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  process.env.SUPABASE_SECRET_KEY = 'test-service-role-key';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key';
  process.env.NEXT_PUBLIC_PRIVY_APP_ID = 'test-privy-app-id';
  process.env.PRIVY_APP_SECRET = 'test-privy-app-secret';
  process.env.PRIVY_APP_ID = 'test-privy-app-id';

  // Assert offline loopback Supabase URL
  expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+/);

  // Require express app after environment is pinned
  app = require('../server');
}, 15000);

afterAll(async () => {
  if (serverHandle) {
    await serverHandle.stop();
  }
});

beforeEach(async () => {
  jest.clearAllMocks();
  // Reset fake Supabase server to canonical seed data
  const res = await fetch(`${fakeServerUrl}/__control/reset`, { method: 'POST' });
  expect(res.ok).toBe(true);
});

describe('[TC-RBAC-02] Authentication and Access Control', () => {
  it('[TC-RBAC-02] POST /api/ai/enhance returns 401 when Authorization header is missing', async () => {
    const res = await request(app)
      .post('/api/ai/enhance')
      .send({ text: 'Procurement for 30 workstations', type: 'procurement' });

    expect(res.statusCode).toBe(401);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toMatch(/Missing or invalid Authorization header/i);
  });

  it('[TC-RBAC-02] POST /api/evaluate-bids returns 401 when Authorization header is missing', async () => {
    const res = await request(app)
      .post('/api/evaluate-bids')
      .send({
        criteria: [{ name: 'Specs/Quality', weight: 100 }],
        bids: [{ id: '00000000-0000-4000-8000-000000000202', amount: 1000 }],
        procurementDetails: { title: 'Test', description: 'Test', budget: 1000 },
      });

    expect(res.statusCode).toBe(401);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toMatch(/Missing or invalid Authorization header/i);
  });

  it('[TC-RBAC-02] POST /api/ai/enhance and POST /api/evaluate-bids return 401 when Authorization token is invalid', async () => {
    const resAi = await request(app)
      .post('/api/ai/enhance')
      .set('Authorization', 'Bearer invalid-expired-token')
      .send({ text: 'Procurement for 30 workstations', type: 'procurement' });

    expect(resAi.statusCode).toBe(401);
    expect(resAi.body).toHaveProperty('error');
    expect(resAi.body.error).toMatch(/Invalid or expired token/i);

    const resEval = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer invalid-expired-token')
      .send({
        criteria: [{ name: 'Specs/Quality', weight: 100 }],
        bids: [{ id: '00000000-0000-4000-8000-000000000202', amount: 1000 }],
        procurementDetails: { title: 'Test', description: 'Test', budget: 1000 },
      });

    expect(resEval.statusCode).toBe(401);
    expect(resEval.body).toHaveProperty('error');
    expect(resEval.body.error).toMatch(/Invalid or expired token/i);
  });
});

describe('[TC-PW-06] AI Bid Evaluation and Persistence', () => {
  it('[TC-PW-06] authenticated POST /api/evaluate-bids evaluates bids and updates ai_score, ai_reasoning, and status in Supabase', async () => {
    const bidId = '00000000-0000-4000-8000-000000000202'; // CANONICAL_IDS['BID-002']

    const mockEvaluation = {
      evaluations: [
        {
          bidId: bidId,
          scores: [
            {
              criterionName: 'Specs/Quality',
              scoreAchieved: 38,
              maxWeight: 40,
              reasoning: 'Meets and exceeds redundant hardware requirements.',
            },
            {
              criterionName: 'Price',
              scoreAchieved: 28,
              maxWeight: 30,
              reasoning: 'Competitive bid within allocated municipal budget.',
            },
            {
              criterionName: 'Supplier Reputation',
              scoreAchieved: 16,
              maxWeight: 20,
              reasoning: 'Verified supplier with strong track record.',
            },
            {
              criterionName: 'Delivery Time',
              scoreAchieved: 9,
              maxWeight: 10,
              reasoning: '14-day turnaround meets delivery constraints.',
            },
          ],
          totalScore: 91,
          aiSummary: 'Well-rounded and compliant bid with excellent hardware specs.',
        },
      ],
    };

    mockGenerateObject.mockResolvedValueOnce({ object: mockEvaluation });

    const requestPayload = {
      criteria: [
        { name: 'Specs/Quality', weight: 40 },
        { name: 'Price', weight: 30 },
        { name: 'Supplier Reputation', weight: 20 },
        { name: 'Delivery Time', weight: 10 },
      ],
      bids: [
        {
          id: bidId,
          amount: 2420000,
          details: 'Dual Xeon Silver rackmount servers with 5-year NBD warranty',
        },
      ],
      procurementDetails: {
        title: 'City Hall Server Infrastructure',
        description: 'Procurement of redundant enterprise servers',
        budget: 2500000,
      },
    };

    const res = await request(app)
      .post('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send(requestPayload);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(mockEvaluation);

    // Verify Supabase was updated with ai_score, ai_reasoning, and status: 'evaluated'
    const dbRes = await fetch(`${fakeServerUrl}/rest/v1/bids?id=eq.${bidId}`);
    expect(dbRes.ok).toBe(true);
    const dbRows = await dbRes.json();
    expect(dbRows).toHaveLength(1);

    const updatedBid = dbRows[0];
    expect(updatedBid.status).toBe('evaluated');
    expect(updatedBid.ai_score).toBe(91);
    expect(typeof updatedBid.ai_reasoning).toBe('string');

    const parsedReasoning = JSON.parse(updatedBid.ai_reasoning);
    expect(parsedReasoning.totalScore).toBe(91);
    expect(parsedReasoning.scores).toHaveLength(4);
    expect(parsedReasoning.scores[0].criterionName).toBe('Specs/Quality');
    expect(parsedReasoning.aiSummary).toBe('Well-rounded and compliant bid with excellent hardware specs.');
  });
});

describe('[TC-AUD-03] Immutable Audit Trail and Method Protection', () => {
  it('[TC-AUD-03] PUT, PATCH, and DELETE to /api/evaluate-bids and /api/ai/enhance fail with 404 or 405 without mutating bids', async () => {
    // 1. Authenticated mutating HTTP methods to /api/evaluate-bids
    const putEval = await request(app)
      .put('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send({ status: 'tampered' });
    expect([404, 405]).toContain(putEval.statusCode);

    const patchEval = await request(app)
      .patch('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001')
      .send({ status: 'tampered' });
    expect([404, 405]).toContain(patchEval.statusCode);

    const deleteEval = await request(app)
      .delete('/api/evaluate-bids')
      .set('Authorization', 'Bearer token-req-001');
    expect([404, 405]).toContain(deleteEval.statusCode);

    // 2. Authenticated mutating HTTP methods to /api/ai/enhance
    const putEnhance = await request(app)
      .put('/api/ai/enhance')
      .set('Authorization', 'Bearer token-req-001')
      .send({ text: 'tampered' });
    expect([404, 405]).toContain(putEnhance.statusCode);

    const patchEnhance = await request(app)
      .patch('/api/ai/enhance')
      .set('Authorization', 'Bearer token-req-001')
      .send({ text: 'tampered' });
    expect([404, 405]).toContain(patchEnhance.statusCode);

    const deleteEnhance = await request(app)
      .delete('/api/ai/enhance')
      .set('Authorization', 'Bearer token-req-001');
    expect([404, 405]).toContain(deleteEnhance.statusCode);

    // 3. Verify bids in database remain untouched (no records mutated or deleted)
    const dbRes = await fetch(`${fakeServerUrl}/rest/v1/bids`);
    expect(dbRes.ok).toBe(true);
    const dbBids = await dbRes.json();
    expect(dbBids).toHaveLength(2); // Canonical BID-002 and BID-005

    const bid2 = dbBids.find((b) => b.id === '00000000-0000-4000-8000-000000000202');
    expect(bid2).toBeDefined();
    expect(bid2.status).toBe('submitted');
    expect(bid2.ai_score).toBeNull();
    expect(bid2.ai_reasoning).toBeNull();

    const bid5 = dbBids.find((b) => b.id === '00000000-0000-4000-8000-000000000205');
    expect(bid5).toBeDefined();
    expect(bid5.status).toBe('won');
    expect(bid5.ai_score).toBe(92);
  });
});

describe('[TC-ERR-03] AI Enhancement Error Handling and Type Defect Check', () => {
  it('[TC-ERR-03] POST /api/ai/enhance returns 500 with clean JSON error when generateText rejects', async () => {
    mockGenerateText.mockRejectedValueOnce(
      new Error('AI Service Unavailable: Gemini API quota exceeded')
    );

    const res = await request(app)
      .post('/api/ai/enhance')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        text: 'Need 30 ergonomic office chairs with lumbar support',
        type: 'procurement',
      });

    expect(res.statusCode).toBe(500);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toMatch(/AI Service Unavailable/i);
  });

  it('[TC-ERR-03] POST /api/ai/enhance succeeds with 200 for valid type "procurement"', async () => {
    mockGenerateText.mockResolvedValueOnce({
      text: 'Procurement specifications: 30 enterprise ergonomic office chairs with adjustable lumbar support and breathable mesh.',
    });

    const res = await request(app)
      .post('/api/ai/enhance')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        text: 'Need 30 ergonomic office chairs with lumbar support',
        type: 'procurement',
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.enhancedText).toContain('Procurement specifications');
  });

  it('[TC-ERR-03] POST /api/ai/enhance returns 400 defect check when UI sends type "acquisition"', async () => {
    // Defect check: web/app/dashboard/agency/new/page.tsx line 119 mistakenly sends type: "acquisition",
    // while backend/routes/ai-enhance.js lines 16-36 only accepts "procurement" or "bid".
    const res = await request(app)
      .post('/api/ai/enhance')
      .set('Authorization', 'Bearer token-req-001')
      .send({
        text: 'Need 30 ergonomic office chairs with lumbar support',
        type: 'acquisition',
      });

    expect(res.statusCode).toBe(400);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toBe("Invalid type. Must be 'procurement' or 'bid'.");
  });
});
