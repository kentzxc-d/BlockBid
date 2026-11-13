/**
 * Canonical test personas and seed fixtures for BlockBid isolated test layers
 * (Vitest API integration, Jest backend integration, Playwright E2E).
 *
 * Hardhat standard mnemonic ("test test test test test test test test test test test junk"):
 *   #0 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 -> ADMIN-001 (owner)
 *   #1 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 -> SUP-001
 *   #2 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC -> SUP-002
 *   #3 0x90F79bf6EB2c4f870365E785982E1f101E93b906 -> SUP-003
 *   #4 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 -> SUP-004
 *   #5 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc -> REQ-001
 *   #6 0x976EA74026E726554dB657fA54763abd0C3a0aa9 -> SUP-UNVERIFIED-01
 *   #7 0x14dC79964da2C08b23698B3D3cc7Ca32193d9955 -> REQ-002
 */

export const TEST_PERSONAS = Object.freeze({
  'token-admin-001': Object.freeze({
    id: 'did:privy:admin-001',
    code: 'ADMIN-001',
    token: 'token-admin-001',
    role: 'admin',
    entity_type: 'government',
    nickname: 'BlockBid Admin',
    verification_status: 'verified',
    reputation_score: 100,
    wallet_address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
    hardhatAccountIndex: 0,
  }),
  'token-req-001': Object.freeze({
    id: 'did:privy:req-001',
    code: 'REQ-001',
    token: 'token-req-001',
    role: 'requestor',
    entity_type: 'government',
    nickname: 'Cebu City Procurement Office',
    verification_status: 'verified',
    reputation_score: 90,
    wallet_address: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
    hardhatAccountIndex: 5,
  }),
  'token-req-002': Object.freeze({
    id: 'did:privy:req-002',
    code: 'REQ-002',
    token: 'token-req-002',
    role: 'requestor',
    entity_type: 'government',
    nickname: 'Provincial Engineering Office',
    verification_status: 'verified',
    reputation_score: 85,
    wallet_address: '0x14dC79964da2C08b23698B3D3cc7Ca32193d9955',
    hardhatAccountIndex: 7,
  }),
  'token-sup-001': Object.freeze({
    id: 'did:privy:sup-001',
    code: 'SUP-001',
    token: 'token-sup-001',
    role: 'supplier',
    entity_type: 'company',
    nickname: 'Apex Tech Solutions',
    verification_status: 'verified',
    reputation_score: 80,
    wallet_address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    hardhatAccountIndex: 1,
  }),
  'token-sup-unverified': Object.freeze({
    id: 'did:privy:sup-unverified-01',
    code: 'SUP-UNVERIFIED-01',
    token: 'token-sup-unverified',
    role: 'supplier',
    entity_type: 'company',
    nickname: 'Pending Vendor Co.',
    verification_status: 'unverified',
    reputation_score: 0,
    wallet_address: '0x976EA74026E726554dB657fA54763abd0C3a0aa9',
    hardhatAccountIndex: 6,
  }),
  'token-sup-002': Object.freeze({
    id: 'did:privy:sup-002',
    code: 'SUP-002',
    token: 'token-sup-002',
    role: 'supplier',
    entity_type: 'company',
    nickname: 'Metro Hardware Corp',
    verification_status: 'verified',
    reputation_score: 75,
    wallet_address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    hardhatAccountIndex: 2,
  }),
  'token-sup-003': Object.freeze({
    id: 'did:privy:sup-003',
    code: 'SUP-003',
    token: 'token-sup-003',
    role: 'supplier',
    entity_type: 'company',
    nickname: 'Visayas Supply Co.',
    verification_status: 'verified',
    reputation_score: 70,
    wallet_address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    hardhatAccountIndex: 3,
  }),
  'token-sup-004': Object.freeze({
    id: 'did:privy:sup-004',
    code: 'SUP-004',
    token: 'token-sup-004',
    role: 'supplier',
    entity_type: 'company',
    nickname: 'Pacific IT Distributors',
    verification_status: 'verified',
    reputation_score: 85,
    wallet_address: '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65',
    hardhatAccountIndex: 4,
  }),
});

export const PERSONA_BY_CODE = Object.freeze(
  Object.fromEntries(Object.values(TEST_PERSONAS).map((p) => [p.code, p]))
);

/**
 * Valid UUID v4 identifiers for canonical test entities (required by Zod UUID
 * validators in web/lib/schemas.ts such as AdminApproveSchema and BidSchema).
 */
export const CANONICAL_IDS = Object.freeze({
  'PRJ-001': '00000000-0000-4000-8000-000000000001',
  'PRJ-002': '00000000-0000-4000-8000-000000000002',
  'PRJ-003': '00000000-0000-4000-8000-000000000003', // Reserved for TC-PW-01 creation
  'PRJ-004': '00000000-0000-4000-8000-000000000004',
  'PRJ-005': '00000000-0000-4000-8000-000000000005',
  'PRJ-006': '00000000-0000-4000-8000-000000000006',
  'PRJ-007': '00000000-0000-4000-8000-000000000007',
  'PRJ-008': '00000000-0000-4000-8000-000000000008',
  'PRJ-009': '00000000-0000-4000-8000-000000000009',
  'PRJ-010': '00000000-0000-4000-8000-000000000010',
  'BID-002': '00000000-0000-4000-8000-000000000202',
  'BID-005': '00000000-0000-4000-8000-000000000205',
  'CAT-IT': '00000000-0000-4000-8000-000000000301',
  'CAT-OFFICE': '00000000-0000-4000-8000-000000000302',
  'CAT-FURNITURE': '00000000-0000-4000-8000-000000000303',
});

function buildCriteriaForProject(projectIndex, projectId, createdAt) {
  const specs = [
    { suffix: '1', name: 'Specs/Quality', description: 'Technical specifications and quality standards', weight_percentage: 40 },
    { suffix: '2', name: 'Price', description: 'Total bid price competitiveness', weight_percentage: 30 },
    { suffix: '3', name: 'Supplier Reputation', description: 'System verified historical performance score', weight_percentage: 20 },
    { suffix: '4', name: 'Delivery Time', description: 'Proposed delivery schedule in calendar days', weight_percentage: 10 },
  ];
  const padProj = String(projectIndex).padStart(2, '0');
  return specs.map((spec) => ({
    id: `00000000-0000-4000-8000-00000001${padProj}0${spec.suffix}`,
    project_id: projectId,
    name: spec.name,
    description: spec.description,
    weight_percentage: spec.weight_percentage,
    created_at: createdAt,
  }));
}

/**
 * Returns a fresh copy of all canonical BlockBid seed tables.
 * Optional `override` supports replacing table arrays or overriding wallet addresses via `override.wallets`.
 */
export function createSeedData(override = {}) {
  const nowMs = Date.now();
  const isoDaysAgo = (days, minutesOffset = 0) =>
    new Date(nowMs - days * 86400_000 - minutesOffset * 60_000).toISOString();
  const isoDaysFromNow = (days) => new Date(nowMs + days * 86400_000).toISOString();

  const walletOverrides = override?.wallets || {};
  const resolveWallet = (persona) =>
    walletOverrides[persona.code] || walletOverrides[persona.id] || persona.wallet_address;

  const profiles = Object.values(TEST_PERSONAS).map((persona, idx) => ({
    id: persona.id,
    role: persona.role,
    entity_type: persona.entity_type,
    nickname: persona.nickname,
    wallet_address: resolveWallet(persona),
    verification_status: persona.verification_status,
    reputation_score: persona.reputation_score,
    avatar_url: null,
    location: persona.code === 'REQ-001' ? 'Cebu City Hall' : 'Cebu City',
    contact_name: persona.nickname,
    contact_number: `+63-32-555-010${idx}`,
    created_at: isoDaysAgo(10 - idx),
  }));

  const defaultDeadline = isoDaysFromNow(30);
  const projectDefs = [
    {
      index: 1,
      id: CANONICAL_IDS['PRJ-001'],
      requestor_id: PERSONA_BY_CODE['REQ-001'].id,
      title: 'City Hall IT Infrastructure Upgrade',
      description: 'Core networking and workstation modernization for municipal departments.',
      budget: 2500000,
      location: 'Cebu City Hall',
      contact_name: 'Elena Santos',
      contact_number: '+63-32-555-0101',
      status: 'pending_approval',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(5, 10),
    },
    {
      index: 2,
      id: CANONICAL_IDS['PRJ-002'],
      requestor_id: PERSONA_BY_CODE['REQ-001'].id,
      title: 'Municipal Server Procurement',
      description: 'Dual-socket rackmount servers with enterprise warranty.',
      budget: 2500000,
      location: 'Cebu City Hall',
      contact_name: 'Elena Santos',
      contact_number: '+63-32-555-0101',
      status: 'open',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(4, 20),
    },
    {
      index: 4,
      id: CANONICAL_IDS['PRJ-004'],
      requestor_id: PERSONA_BY_CODE['REQ-001'].id,
      title: 'Department Workstation Refresh',
      description: 'Desktop systems for treasury and engineering offices.',
      budget: 1500000,
      location: 'Cebu City Annex',
      contact_name: 'Elena Santos',
      contact_number: '+63-32-555-0101',
      status: 'pending_approval',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(4, 10),
    },
    {
      index: 5,
      id: CANONICAL_IDS['PRJ-005'],
      requestor_id: PERSONA_BY_CODE['REQ-001'].id,
      title: 'Enterprise Cloud Backup Hardware',
      description: 'High-availability NAS backup appliances with redundant storage.',
      budget: 2500000,
      location: 'Cebu City Hall',
      contact_name: 'Elena Santos',
      contact_number: '+63-32-555-0101',
      status: 'awarded',
      deadline: defaultDeadline,
      awarded_supplier_id: PERSONA_BY_CODE['SUP-001'].id,
      awarded_at: isoDaysAgo(1),
      created_at: isoDaysAgo(3, 30),
    },
    {
      index: 6,
      id: CANONICAL_IDS['PRJ-006'],
      requestor_id: PERSONA_BY_CODE['REQ-002'].id,
      title: 'Regional Data Center Core Switches',
      description: '40GbE managed core switches with dual power supplies.',
      budget: 8000000,
      location: 'Provincial Capitol',
      contact_name: 'Marco Reyes',
      contact_number: '+63-32-555-0107',
      status: 'open',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(3, 20),
    },
    {
      index: 7,
      id: CANONICAL_IDS['PRJ-007'],
      requestor_id: PERSONA_BY_CODE['REQ-002'].id,
      title: 'Campus Fiber Optic Backbone',
      description: 'Single-mode armored fiber deployment and termination.',
      budget: 5000000,
      location: 'Provincial Capitol',
      contact_name: 'Marco Reyes',
      contact_number: '+63-32-555-0107',
      status: 'open',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(3, 10),
    },
    {
      index: 8,
      id: CANONICAL_IDS['PRJ-008'],
      requestor_id: PERSONA_BY_CODE['REQ-002'].id,
      title: 'Disaster Recovery Storage Array',
      description: 'All-flash SAN storage unit for emergency operations.',
      budget: 4000000,
      location: 'Provincial Capitol',
      contact_name: 'Marco Reyes',
      contact_number: '+63-32-555-0107',
      status: 'open',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(2, 20),
    },
    {
      index: 9,
      id: CANONICAL_IDS['PRJ-009'],
      requestor_id: PERSONA_BY_CODE['REQ-002'].id,
      title: 'Civic Center Security Cameras',
      description: 'IP surveillance cameras and NVR cluster.',
      budget: 3000000,
      location: 'Civic Center',
      contact_name: 'Marco Reyes',
      contact_number: '+63-32-555-0107',
      status: 'open',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(2, 10),
    },
    {
      index: 10,
      id: CANONICAL_IDS['PRJ-010'],
      requestor_id: PERSONA_BY_CODE['REQ-002'].id,
      title: 'Smart Traffic Controller Units',
      description: 'Adaptive intersection controllers with battery backup.',
      budget: 2000000,
      location: 'Traffic Command Center',
      contact_name: 'Marco Reyes',
      contact_number: '+63-32-555-0107',
      status: 'open',
      deadline: defaultDeadline,
      awarded_supplier_id: null,
      awarded_at: null,
      created_at: isoDaysAgo(1, 30),
    },
  ];

  const projects = projectDefs.map(({ index: _idx, ...proj }) => proj);
  const project_criteria = projectDefs.flatMap((def) =>
    buildCriteriaForProject(def.index, def.id, def.created_at)
  );

  const prj2Criteria = project_criteria.filter((c) => c.project_id === CANONICAL_IDS['PRJ-002']);
  const prj5Criteria = project_criteria.filter((c) => c.project_id === CANONICAL_IDS['PRJ-005']);

  const bid5Evaluation = {
    bidId: CANONICAL_IDS['BID-005'],
    totalScore: 92,
    aiSummary: 'Strong technical alignment, competitive pricing below budget, and 80/100 verified supplier reputation.',
    scores: [
      { criterionName: 'Specs/Quality', scoreAchieved: 37, maxWeight: 40, reasoning: 'Meets all redundant storage and hardware specs.' },
      { criterionName: 'Price', scoreAchieved: 28, maxWeight: 30, reasoning: 'Offered 2,350,000 PHPB within 2,500,000 PHPB budget.' },
      { criterionName: 'Supplier Reputation', scoreAchieved: 17, maxWeight: 20, reasoning: 'Verified supplier with 80/100 system reputation.' },
      { criterionName: 'Delivery Time', scoreAchieved: 10, maxWeight: 10, reasoning: 'Committed to 10-day delivery schedule.' },
    ],
  };

  const bids = [
    {
      id: CANONICAL_IDS['BID-002'],
      project_id: CANONICAL_IDS['PRJ-002'],
      supplier_id: PERSONA_BY_CODE['SUP-002'].id,
      anonymous_alias: 'Supplier-7B2C',
      status: 'submitted',
      on_chain_hash: '0x' + '2'.repeat(64),
      ai_score: null,
      ai_reasoning: null,
      created_at: isoDaysAgo(2),
    },
    {
      id: CANONICAL_IDS['BID-005'],
      project_id: CANONICAL_IDS['PRJ-005'],
      supplier_id: PERSONA_BY_CODE['SUP-001'].id,
      anonymous_alias: 'Supplier-9C4E',
      status: 'won',
      on_chain_hash: '0x' + '5'.repeat(64),
      ai_score: 92,
      ai_reasoning: JSON.stringify(bid5Evaluation),
      created_at: isoDaysAgo(2, 15),
    },
  ];

  const bid_values = [
    {
      id: '00000000-0000-4000-8000-000000020201',
      bid_id: CANONICAL_IDS['BID-002'],
      criteria_id: prj2Criteria[0].id,
      value: 'Dual Xeon Silver rackmount servers with 5-year NBD warranty',
      created_at: isoDaysAgo(2),
    },
    {
      id: '00000000-0000-4000-8000-000000020202',
      bid_id: CANONICAL_IDS['BID-002'],
      criteria_id: prj2Criteria[1].id,
      value: '2,420,000 PHPB',
      created_at: isoDaysAgo(2),
    },
    {
      id: '00000000-0000-4000-8000-000000020203',
      bid_id: CANONICAL_IDS['BID-002'],
      criteria_id: prj2Criteria[3].id,
      value: '14 Days',
      created_at: isoDaysAgo(2),
    },
    {
      id: '00000000-0000-4000-8000-000000020501',
      bid_id: CANONICAL_IDS['BID-005'],
      criteria_id: prj5Criteria[0].id,
      value: 'Enterprise dual-controller NAS with 120TB RAID-6 array',
      created_at: isoDaysAgo(2, 15),
    },
    {
      id: '00000000-0000-4000-8000-000000020502',
      bid_id: CANONICAL_IDS['BID-005'],
      criteria_id: prj5Criteria[1].id,
      value: '2,350,000 PHPB',
      created_at: isoDaysAgo(2, 15),
    },
    {
      id: '00000000-0000-4000-8000-000000020503',
      bid_id: CANONICAL_IDS['BID-005'],
      criteria_id: prj5Criteria[3].id,
      value: '10 Days',
      created_at: isoDaysAgo(2, 15),
    },
  ];

  const categories = [
    { id: CANONICAL_IDS['CAT-IT'], name: 'IT Equipment', created_at: isoDaysAgo(20) },
    { id: CANONICAL_IDS['CAT-OFFICE'], name: 'Office Supplies', created_at: isoDaysAgo(20) },
    { id: CANONICAL_IDS['CAT-FURNITURE'], name: 'Furniture', created_at: isoDaysAgo(20) },
  ];

  const price_references = [
    {
      id: '00000000-0000-4000-8000-000000000401',
      category_id: CANONICAL_IDS['CAT-IT'],
      item_name: 'Office Laptop',
      suggested_price: 50000,
      last_updated: isoDaysAgo(1),
    },
    {
      id: '00000000-0000-4000-8000-000000000402',
      category_id: CANONICAL_IDS['CAT-IT'],
      item_name: 'Network Router',
      suggested_price: 12000,
      last_updated: isoDaysAgo(2),
    },
    {
      id: '00000000-0000-4000-8000-000000000403',
      category_id: CANONICAL_IDS['CAT-FURNITURE'],
      item_name: 'Ergonomic Office Chair',
      suggested_price: 8500,
      last_updated: isoDaysAgo(3),
    },
    {
      id: '00000000-0000-4000-8000-000000000404',
      category_id: CANONICAL_IDS['CAT-OFFICE'],
      item_name: 'A4 Bond Paper (Ream)',
      suggested_price: 180,
      last_updated: isoDaysAgo(4),
    },
  ];

  const workspace_messages = [
    {
      id: '00000000-0000-4000-8000-000000000501',
      project_id: CANONICAL_IDS['PRJ-005'],
      sender_id: PERSONA_BY_CODE['REQ-001'].id,
      content: 'Contract awarded. Please coordinate delivery schedule at Cebu City Hall.',
      created_at: isoDaysAgo(1),
    },
  ];

  const notifications = [
    {
      id: '00000000-0000-4000-8000-000000000601',
      profile_id: PERSONA_BY_CODE['SUP-001'].id,
      type: 'award',
      title: '[ BID_AWARDED ]',
      message: 'Congratulations! Your bid for "Enterprise Cloud Backup Hardware" was selected as the winner.',
      link: `/dashboard/acquisitions/${CANONICAL_IDS['PRJ-005']}/workspace`,
      is_read: false,
      created_at: isoDaysAgo(1),
    },
  ];

  const data = {
    profiles,
    projects,
    project_criteria,
    bids,
    bid_values,
    categories,
    price_references,
    workspace_messages,
    notifications,
  };

  if (override && typeof override === 'object') {
    for (const [key, val] of Object.entries(override)) {
      if (key === 'wallets') continue;
      if (Array.isArray(val)) {
        data[key] = structuredClone(val);
      }
    }
  }

  return data;
}
