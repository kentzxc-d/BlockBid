import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { startFakeSupabaseServer } from './fake-supabase-server.mjs';
import { createSeedData, TEST_PERSONAS, CANONICAL_IDS } from './seed-fixtures.mjs';

const require = createRequire(new URL('../../web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');

test('seed fixtures expose canonical personas, projects, bids, and price references', () => {
  assert.ok(TEST_PERSONAS['token-admin-001']);
  assert.equal(TEST_PERSONAS['token-admin-001'].role, 'admin');
  assert.equal(TEST_PERSONAS['token-req-001'].role, 'requestor');
  assert.equal(TEST_PERSONAS['token-sup-001'].role, 'supplier');
  assert.equal(TEST_PERSONAS['token-sup-001'].verification_status, 'verified');
  assert.equal(TEST_PERSONAS['token-sup-unverified'].verification_status, 'unverified');
  assert.match(TEST_PERSONAS['token-sup-001'].wallet_address, /^0x[a-fA-F0-9]{40}$/);
  assert.match(TEST_PERSONAS['token-sup-003'].wallet_address, /^0x[a-fA-F0-9]{40}$/);
  assert.match(TEST_PERSONAS['token-sup-004'].wallet_address, /^0x[a-fA-F0-9]{40}$/);

  const seed = createSeedData();
  for (const table of [
    'profiles',
    'projects',
    'project_criteria',
    'bids',
    'bid_values',
    'categories',
    'price_references',
    'workspace_messages',
    'notifications',
  ]) {
    assert.ok(Array.isArray(seed[table]), `expected array for table ${table}`);
  }

  const laptopRef = seed.price_references.find((r) => r.item_name === 'Office Laptop');
  assert.ok(laptopRef, 'expected Office Laptop price reference');
  assert.equal(laptopRef.suggested_price, 50000);

  for (const key of ['PRJ-001', 'PRJ-002', 'PRJ-004', 'PRJ-005', 'PRJ-006', 'PRJ-007', 'PRJ-008', 'PRJ-009', 'PRJ-010']) {
    const id = CANONICAL_IDS[key];
    assert.ok(id, `expected CANONICAL_IDS[${key}]`);
    assert.ok(seed.projects.some((p) => p.id === id), `expected seeded project ${key}`);
  }

  assert.ok(seed.bids.some((b) => b.id === CANONICAL_IDS['BID-002']));
  assert.ok(seed.bids.some((b) => b.id === CANONICAL_IDS['BID-005']));

  // Anti-spam guard in web/app/api/acquisitions/route.ts enforces < 5 active/pending projects per requestor
  const req001Active = seed.projects.filter(
    (p) => p.requestor_id === TEST_PERSONAS['token-req-001'].id && ['open', 'pending_approval'].includes(p.status)
  );
  assert.ok(req001Active.length < 5, `expected REQ-001 active/pending projects < 5, got ${req001Active.length}`);
});

test('fake PostgREST server supports filters, order, limit, head count, single, and maybeSingle', async (t) => {
  const server = await startFakeSupabaseServer();
  t.after(() => server.close());

  const supabase = createClient(server.url, 'test-service-role-key');

  // eq + neq
  const { data: openNotReq2, error: eqNeqErr } = await supabase
    .from('projects')
    .select('id, status, requestor_id')
    .eq('status', 'open')
    .neq('id', CANONICAL_IDS['PRJ-002']);
  assert.equal(eqNeqErr, null);
  assert.ok(openNotReq2.length >= 5);
  assert.ok(openNotReq2.every((p) => p.status === 'open' && p.id !== CANONICAL_IDS['PRJ-002']));

  // in + order
  const { data: portalProjects, error: inErr } = await supabase
    .from('projects')
    .select('id, title, status, awarded_at')
    .in('status', ['awarded', 'closed'])
    .order('awarded_at', { ascending: false });
  assert.equal(inErr, null);
  assert.ok(portalProjects.length >= 1);
  assert.ok(portalProjects.every((p) => p.status === 'awarded' || p.status === 'closed'));

  // ilike + order + limit
  const { data: priceMatches, error: ilikeErr } = await supabase
    .from('price_references')
    .select('item_name, suggested_price')
    .ilike('item_name', '%laptop%')
    .order('last_updated', { ascending: false })
    .limit(5);
  assert.equal(ilikeErr, null);
  assert.equal(priceMatches.length, 1);
  assert.equal(priceMatches[0].item_name, 'Office Laptop');
  assert.equal(priceMatches[0].suggested_price, 50000);

  // like
  const { data: nonReceiptMsg, error: likeErr } = await supabase
    .from('workspace_messages')
    .select('id')
    .eq('project_id', CANONICAL_IDS['PRJ-005'])
    .like('content', '[SYSTEM_BLOCKCHAIN_RECEIPT]%')
    .maybeSingle();
  assert.equal(likeErr, null);
  assert.equal(nonReceiptMsg, null);

  // gte on ISO timestamp
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data: recentProfiles, error: gteErr } = await supabase
    .from('profiles')
    .select('id, created_at')
    .gte('created_at', thirtyDaysAgo);
  assert.equal(gteErr, null);
  assert.equal(recentProfiles.length, server.getTable('profiles').length);

  // count: 'exact', head: true
  const { data: headData, count: totalProfiles, error: countErr } = await supabase
    .from('profiles')
    .select('*', { count: 'exact', head: true });
  assert.equal(countErr, null);
  assert.equal(headData, null);
  assert.equal(totalProfiles, server.getTable('profiles').length);

  const { count: wonCount, error: wonErr } = await supabase
    .from('bids')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'won');
  assert.equal(wonErr, null);
  assert.equal(wonCount, 1);

  // .single() PGRST116 (406) when 0 rows match
  const { data: missingData, error: missingErr, status: missingStatus } = await supabase
    .from('projects')
    .select('*')
    .eq('id', '00000000-0000-4000-8000-999999999999')
    .single();
  assert.equal(missingData, null);
  assert.equal(missingStatus, 406);
  assert.equal(missingErr?.code, 'PGRST116');

  // .single() PGRST116 (406) when multiple rows match
  const { data: multiData, error: multiErr, status: multiStatus } = await supabase
    .from('projects')
    .select('*')
    .eq('status', 'open')
    .single();
  assert.equal(multiData, null);
  assert.equal(multiStatus, 406);
  assert.equal(multiErr?.code, 'PGRST116');

  // .maybeSingle() returns null without error when 0 rows match
  const { data: maybeMissing, error: maybeErr } = await supabase
    .from('projects')
    .select('id')
    .eq('id', '00000000-0000-4000-8000-999999999999')
    .maybeSingle();
  assert.equal(maybeErr, null);
  assert.equal(maybeMissing, null);
});

test('fake PostgREST server supports embedded relation selects', async (t) => {
  const server = await startFakeSupabaseServer();
  t.after(() => server.close());

  const supabase = createClient(server.url, 'test-service-role-key');

  // projects with bids(count) when 1 bid vs 0 bids
  const { data: projectsWithCount, error: countEmbedErr } = await supabase
    .from('projects')
    .select('id, title, bids(count)')
    .eq('id', CANONICAL_IDS['PRJ-002'])
    .single();
  assert.equal(countEmbedErr, null);
  assert.equal(projectsWithCount.id, CANONICAL_IDS['PRJ-002']);
  assert.deepEqual(projectsWithCount.bids, [{ count: 1 }]);

  const { data: zeroBidProject, error: zeroBidErr } = await supabase
    .from('projects')
    .select('id, bids(count)')
    .eq('id', CANONICAL_IDS['PRJ-001'])
    .single();
  assert.equal(zeroBidErr, null);
  assert.deepEqual(zeroBidProject.bids, [{ count: 0 }]);

  // bids with bid_values(criteria_id, value) and profiles:supplier_id(reputation_score)
  const { data: bidsWithDetails, error: bidsEmbedErr } = await supabase
    .from('bids')
    .select(`
      id,
      supplier_id,
      anonymous_alias,
      bid_values (
        criteria_id,
        value
      ),
      profiles:supplier_id (
        reputation_score
      )
    `)
    .eq('project_id', CANONICAL_IDS['PRJ-005']);
  assert.equal(bidsEmbedErr, null);
  assert.equal(bidsWithDetails.length, 1);
  assert.ok(Array.isArray(bidsWithDetails[0].bid_values));
  assert.ok(bidsWithDetails[0].bid_values.length >= 1);
  assert.ok('criteria_id' in bidsWithDetails[0].bid_values[0]);
  assert.ok('value' in bidsWithDetails[0].bid_values[0]);
  assert.equal(bidsWithDetails[0].profiles.reputation_score, TEST_PERSONAS['token-sup-001'].reputation_score);

  // bids with projects(...) and bid_values(value)
  const { data: supplierBids, error: supBidsErr } = await supabase
    .from('bids')
    .select('id, project_id, projects(title, budget, status), bid_values(value)')
    .eq('supplier_id', TEST_PERSONAS['token-sup-001'].id);
  assert.equal(supBidsErr, null);
  assert.equal(supplierBids.length, 1);
  assert.equal(supplierBids[0].projects.status, 'awarded');
  assert.ok(supplierBids[0].bid_values.length >= 1);
});

test('fake PostgREST server supports mutations, upsert, UUID defaults, and 23505 unique constraint', async (t) => {
  const server = await startFakeSupabaseServer();
  t.after(() => server.close());

  const supabase = createClient(server.url, 'test-service-role-key');

  // Insert project without id -> generates UUID
  const { data: insertedProj, error: insertProjErr } = await supabase
    .from('projects')
    .insert([
      {
        requestor_id: TEST_PERSONAS['token-req-001'].id,
        title: 'Office Laptop (50 Units)',
        budget: 2500000,
        deadline: new Date(Date.now() + 86400_000).toISOString(),
        status: 'pending_approval',
      },
    ])
    .select()
    .single();
  assert.equal(insertProjErr, null);
  assert.match(insertedProj.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

  // Unique constraint 23505 (409) on duplicate (project_id, supplier_id) in bids
  const { data: firstBid, error: firstBidErr } = await supabase
    .from('bids')
    .insert([
      {
        project_id: CANONICAL_IDS['PRJ-010'],
        supplier_id: TEST_PERSONAS['token-sup-001'].id,
        anonymous_alias: 'Supplier-1111',
        on_chain_hash: '0x' + 'a'.repeat(64),
      },
    ])
    .select()
    .single();
  assert.equal(firstBidErr, null);
  assert.equal(firstBid.status, 'submitted');

  const { data: dupBid, error: dupBidErr, status: dupStatus } = await supabase
    .from('bids')
    .insert([
      {
        project_id: CANONICAL_IDS['PRJ-010'],
        supplier_id: TEST_PERSONAS['token-sup-001'].id,
        anonymous_alias: 'Supplier-2222',
        on_chain_hash: '0x' + 'b'.repeat(64),
      },
    ])
    .select()
    .single();
  assert.equal(dupBid, null);
  assert.equal(dupStatus, 409);
  assert.equal(dupBidErr?.code, '23505');

  // Upsert profile (existing update + new insert)
  const { data: upserted, error: upsertErr } = await supabase
    .from('profiles')
    .upsert([
      {
        id: TEST_PERSONAS['token-sup-001'].id,
        role: 'supplier',
        nickname: 'Apex Tech Updated',
      },
    ])
    .select();
  assert.equal(upsertErr, null);
  assert.equal(upserted.length, 1);
  assert.equal(upserted[0].nickname, 'Apex Tech Updated');
  assert.equal(upserted[0].reputation_score, TEST_PERSONAS['token-sup-001'].reputation_score);

  // Patch & Delete
  const { data: patched, error: patchErr } = await supabase
    .from('projects')
    .update({ status: 'open' })
    .eq('id', insertedProj.id)
    .select()
    .single();
  assert.equal(patchErr, null);
  assert.equal(patched.status, 'open');

  const { error: delErr } = await supabase
    .from('projects')
    .delete()
    .eq('id', insertedProj.id);
  assert.equal(delErr, null);
  assert.equal(
    server.getTable('projects').some((p) => p.id === insertedProj.id),
    false
  );
});

test('fake PostgREST server supports fault injection, getTable inspection, reset, and HTTP control endpoints', async (t) => {
  const server = await startFakeSupabaseServer();
  t.after(() => server.close());

  const supabase = createClient(server.url, 'test-service-role-key');

  server.setFault({ table: 'project_criteria', method: 'POST', status: 500, message: 'Injected DB outage' });

  // Inserting into projects succeeds
  const { data: project, error: projErr } = await supabase
    .from('projects')
    .insert([
      {
        requestor_id: TEST_PERSONAS['token-req-001'].id,
        title: 'Network Routers',
        budget: 400000,
        deadline: new Date(Date.now() + 86400_000).toISOString(),
        status: 'open',
      },
    ])
    .select()
    .single();
  assert.equal(projErr, null);
  assert.ok(server.getTable('projects').some((p) => p.id === project.id));

  // Inserting into project_criteria fails with 500
  const { error: critErr, status: critStatus } = await supabase
    .from('project_criteria')
    .insert([
      {
        project_id: project.id,
        name: 'Price',
        weight_percentage: 100,
      },
    ]);
  assert.equal(critStatus, 500);
  assert.equal(critErr?.message, 'Injected DB outage');

  // reset() clears fault and restores initial seed state
  server.reset();
  assert.equal(
    server.getTable('projects').some((p) => p.id === project.id),
    false
  );

  // Fault and state via HTTP /__control/* endpoints
  const faultRes = await fetch(`${server.url}/__control/fault`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ table: 'bids', method: 'POST', status: 503, message: 'Service unavailable' }),
  });
  assert.equal(faultRes.status, 200);

  const { status: bidFailStatus } = await supabase
    .from('bids')
    .insert([{ project_id: CANONICAL_IDS['PRJ-010'], supplier_id: TEST_PERSONAS['token-sup-001'].id, anonymous_alias: 'Alias' }]);
  assert.equal(bidFailStatus, 503);

  const stateRes = await fetch(`${server.url}/__control/state`);
  assert.equal(stateRes.status, 200);
  const stateJson = await stateRes.json();
  assert.equal(stateJson.fault.status, 503);
  assert.ok(Array.isArray(stateJson.tables.projects));

  const resetRes = await fetch(`${server.url}/__control/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(resetRes.status, 200);

  const stateAfterReset = await (await fetch(`${server.url}/__control/state`)).json();
  assert.equal(stateAfterReset.fault, null);

  // reset({ wallets }) works even when initialData was explicitly supplied
  const customServer = await startFakeSupabaseServer({ initialData: createSeedData() });
  t.after(() => customServer.close());
  customServer.reset({ wallets: { 'SUP-001': '0x1111111111111111111111111111111111111111' } });
  const updatedSup1 = customServer
    .getTable('profiles')
    .find((p) => p.id === TEST_PERSONAS['token-sup-001'].id);
  assert.equal(updatedSup1.wallet_address, '0x1111111111111111111111111111111111111111');
});
