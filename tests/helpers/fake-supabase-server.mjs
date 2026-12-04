import http from 'node:http';
import crypto from 'node:crypto';
import { createSeedData, PERSONA_BY_CODE } from './seed-fixtures.mjs';

const EMPTY_TABLES = [
  'profiles',
  'projects',
  'project_criteria',
  'bids',
  'bid_values',
  'categories',
  'price_references',
  'workspace_messages',
  'notifications',
  'benchmark_items',
  'price_proposals',
  'verification_documents',
  'gas_sponsorships',
  'processed_payment_webhooks',
  'audit_logs',
  'withdrawal_requests',
];

const TABLES_WITHOUT_AUTO_UUID = new Set(['profiles']);

const TABLE_DEFAULTS = {
  profiles: () => ({ verification_status: 'unverified', reputation_score: 0 }),
  projects: () => ({ status: 'open', awarded_supplier_id: null, awarded_at: null }),
  bids: () => ({ status: 'submitted', on_chain_hash: null, ai_score: null, ai_reasoning: null }),
  notifications: () => ({ is_read: false }),
  price_references: () => ({ last_updated: new Date().toISOString() }),
  price_proposals: () => ({ status: 'pending' }),
  withdrawal_requests: () => ({ status: 'pending_review' }),
  audit_logs: () => ({ metadata: {} }),
};

const UNIQUE_CONSTRAINTS = {
  bids: [{ cols: ['project_id', 'supplier_id'], name: 'bids_project_id_supplier_id_key' }],
  categories: [{ cols: ['name'], name: 'categories_name_key' }],
  price_references: [{ cols: ['category_id', 'item_name'], name: 'price_references_category_id_item_name_key' }],
  processed_payment_webhooks: [{ cols: ['event_id'], name: 'processed_payment_webhooks_event_id_key' }],
};

const RELATIONS = {
  projects: {
    bids: { targetTable: 'bids', localKey: 'id', foreignKey: 'project_id', cardinality: 'many' },
    project_criteria: { targetTable: 'project_criteria', localKey: 'id', foreignKey: 'project_id', cardinality: 'many' },
    workspace_messages: { targetTable: 'workspace_messages', localKey: 'id', foreignKey: 'project_id', cardinality: 'many' },
    profiles: { targetTable: 'profiles', localKey: 'requestor_id', foreignKey: 'id', cardinality: 'one' },
    requestor_id: { targetTable: 'profiles', localKey: 'requestor_id', foreignKey: 'id', cardinality: 'one' },
    awarded_supplier_id: { targetTable: 'profiles', localKey: 'awarded_supplier_id', foreignKey: 'id', cardinality: 'one' },
  },
  bids: {
    projects: { targetTable: 'projects', localKey: 'project_id', foreignKey: 'id', cardinality: 'one' },
    project_id: { targetTable: 'projects', localKey: 'project_id', foreignKey: 'id', cardinality: 'one' },
    bid_values: { targetTable: 'bid_values', localKey: 'id', foreignKey: 'bid_id', cardinality: 'many' },
    profiles: { targetTable: 'profiles', localKey: 'supplier_id', foreignKey: 'id', cardinality: 'one' },
    supplier_id: { targetTable: 'profiles', localKey: 'supplier_id', foreignKey: 'id', cardinality: 'one' },
  },
  bid_values: {
    bids: { targetTable: 'bids', localKey: 'bid_id', foreignKey: 'id', cardinality: 'one' },
    bid_id: { targetTable: 'bids', localKey: 'bid_id', foreignKey: 'id', cardinality: 'one' },
    project_criteria: { targetTable: 'project_criteria', localKey: 'criteria_id', foreignKey: 'id', cardinality: 'one' },
    criteria_id: { targetTable: 'project_criteria', localKey: 'criteria_id', foreignKey: 'id', cardinality: 'one' },
  },
  project_criteria: {
    projects: { targetTable: 'projects', localKey: 'project_id', foreignKey: 'id', cardinality: 'one' },
    project_id: { targetTable: 'projects', localKey: 'project_id', foreignKey: 'id', cardinality: 'one' },
    bid_values: { targetTable: 'bid_values', localKey: 'id', foreignKey: 'criteria_id', cardinality: 'many' },
  },
  profiles: {
    projects: { targetTable: 'projects', localKey: 'id', foreignKey: 'requestor_id', cardinality: 'many' },
    bids: { targetTable: 'bids', localKey: 'id', foreignKey: 'supplier_id', cardinality: 'many' },
    notifications: { targetTable: 'notifications', localKey: 'id', foreignKey: 'profile_id', cardinality: 'many' },
    verification_documents: { targetTable: 'verification_documents', localKey: 'id', foreignKey: 'profile_id', cardinality: 'many' },
    workspace_messages: { targetTable: 'workspace_messages', localKey: 'id', foreignKey: 'sender_id', cardinality: 'many' },
    price_proposals: { targetTable: 'price_proposals', localKey: 'id', foreignKey: 'supplier_id', cardinality: 'many' },
  },
  categories: {
    price_references: { targetTable: 'price_references', localKey: 'id', foreignKey: 'category_id', cardinality: 'many' },
  },
  price_references: {
    categories: { targetTable: 'categories', localKey: 'category_id', foreignKey: 'id', cardinality: 'one' },
    category_id: { targetTable: 'categories', localKey: 'category_id', foreignKey: 'id', cardinality: 'one' },
  },
  price_proposals: {
    profiles: { targetTable: 'profiles', localKey: 'supplier_id', foreignKey: 'id', cardinality: 'one' },
    supplier_id: { targetTable: 'profiles', localKey: 'supplier_id', foreignKey: 'id', cardinality: 'one' },
  },
  workspace_messages: {
    projects: { targetTable: 'projects', localKey: 'project_id', foreignKey: 'id', cardinality: 'one' },
    project_id: { targetTable: 'projects', localKey: 'project_id', foreignKey: 'id', cardinality: 'one' },
    profiles: { targetTable: 'profiles', localKey: 'sender_id', foreignKey: 'id', cardinality: 'one' },
    sender_id: { targetTable: 'profiles', localKey: 'sender_id', foreignKey: 'id', cardinality: 'one' },
  },
};

function buildInitialTables(baseSeed, override) {
  const tables = {};
  for (const name of EMPTY_TABLES) {
    tables[name] = [];
  }
  const source = baseSeed || createSeedData(override);
  for (const [name, rows] of Object.entries(source)) {
    tables[name] = structuredClone(Array.isArray(rows) ? rows : []);
  }
  if (baseSeed && override && typeof override === 'object') {
    for (const [name, rows] of Object.entries(override)) {
      if (name === 'wallets') continue;
      if (Array.isArray(rows)) {
        tables[name] = structuredClone(rows);
      }
    }
    if (override.wallets && typeof override.wallets === 'object' && Array.isArray(tables.profiles)) {
      const walletMap = new Map();
      for (const [key, addr] of Object.entries(override.wallets)) {
        const targetId = PERSONA_BY_CODE[key]?.id || key;
        walletMap.set(targetId, addr);
      }
      tables.profiles = tables.profiles.map((profile) =>
        walletMap.has(profile.id)
          ? { ...profile, wallet_address: walletMap.get(profile.id) }
          : profile
      );
    }
  }
  return tables;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = payload === undefined ? '' : JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Range',
    ...extraHeaders,
  });
  res.end(body);
}

function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Range',
    ...extraHeaders,
  });
  res.end();
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return null;
  return JSON.parse(raw);
}

function parsePrefer(req) {
  const rawHeader = req.headers.prefer;
  const parts = (Array.isArray(rawHeader) ? rawHeader.join(',') : rawHeader || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  let returnRepresentation = false;
  let count = null;
  let resolution = null;

  for (const part of parts) {
    if (part === 'return=representation') returnRepresentation = true;
    else if (part.startsWith('count=')) count = part.slice('count='.length);
    else if (part.startsWith('resolution=')) resolution = part.slice('resolution='.length);
  }

  return { returnRepresentation, count, resolution };
}

function acceptsSingleObject(req) {
  const accept = String(req.headers.accept || '');
  return accept.includes('application/vnd.pgrst.object+json');
}

function isIsoDateString(val) {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val) && !Number.isNaN(Date.parse(val));
}

function coerceValue(rowVal, rawStr) {
  if (typeof rowVal === 'number') {
    const num = Number(rawStr);
    if (!Number.isNaN(num) && rawStr !== '') return num;
  }
  if (typeof rowVal === 'boolean') {
    if (rawStr === 'true') return true;
    if (rawStr === 'false') return false;
  }
  return rawStr;
}

function compareValues(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  if (isIsoDateString(a) && isIsoDateString(b)) {
    return Date.parse(a) - Date.parse(b);
  }
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function likePatternToRegExp(pattern, caseInsensitive) {
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '%') regexStr += '.*';
    else if (ch === '_') regexStr += '.';
    else regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  regexStr += '$';
  return new RegExp(regexStr, caseInsensitive ? 'is' : 's');
}

function parseInValues(rawList) {
  const inner = rawList.startsWith('(') && rawList.endsWith(')') ? rawList.slice(1, -1) : rawList;
  if (!inner) return [];
  const items = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      items.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  items.push(current);
  return items;
}

function matchCondition(row, col, expr) {
  if (expr.startsWith('not.')) {
    return !matchCondition(row, col, expr.slice(4));
  }

  const dotIdx = expr.indexOf('.');
  if (dotIdx === -1) return true;
  const op = expr.slice(0, dotIdx);
  const rawVal = expr.slice(dotIdx + 1);
  const rowVal = row[col];

  switch (op) {
    case 'eq':
      if (rowVal === null || rowVal === undefined) return false;
      return compareValues(rowVal, coerceValue(rowVal, rawVal)) === 0;
    case 'neq':
      if (rowVal === null || rowVal === undefined) return false;
      return compareValues(rowVal, coerceValue(rowVal, rawVal)) !== 0;
    case 'gt':
      if (rowVal === null || rowVal === undefined) return false;
      return compareValues(rowVal, coerceValue(rowVal, rawVal)) > 0;
    case 'gte':
      if (rowVal === null || rowVal === undefined) return false;
      return compareValues(rowVal, coerceValue(rowVal, rawVal)) >= 0;
    case 'lt':
      if (rowVal === null || rowVal === undefined) return false;
      return compareValues(rowVal, coerceValue(rowVal, rawVal)) < 0;
    case 'lte':
      if (rowVal === null || rowVal === undefined) return false;
      return compareValues(rowVal, coerceValue(rowVal, rawVal)) <= 0;
    case 'like':
      if (rowVal === null || rowVal === undefined) return false;
      return likePatternToRegExp(rawVal, false).test(String(rowVal));
    case 'ilike':
      if (rowVal === null || rowVal === undefined) return false;
      return likePatternToRegExp(rawVal, true).test(String(rowVal));
    case 'match':
      if (rowVal === null || rowVal === undefined) return false;
      return new RegExp(rawVal).test(String(rowVal));
    case 'imatch':
      if (rowVal === null || rowVal === undefined) return false;
      return new RegExp(rawVal, 'i').test(String(rowVal));
    case 'is':
      if (rawVal === 'null') return rowVal === null || rowVal === undefined;
      if (rawVal === 'true') return rowVal === true;
      if (rawVal === 'false') return rowVal === false;
      return false;
    case 'isdistinct':
      if (rawVal === 'null') return rowVal !== null && rowVal !== undefined;
      if (rowVal === null || rowVal === undefined) return true;
      return compareValues(rowVal, coerceValue(rowVal, rawVal)) !== 0;
    case 'in': {
      if (rowVal === null || rowVal === undefined) return false;
      const list = parseInValues(rawVal);
      return list.some((item) => compareValues(rowVal, coerceValue(rowVal, item)) === 0);
    }
    default:
      return true;
  }
}

function splitTopLevelCommas(str) {
  const parts = [];
  let current = '';
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '(') {
      depth++;
      current += ch;
    } else if (!inQuotes && ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (!inQuotes && depth === 0 && ch === ',') {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function applyOrFilter(row, orExpr) {
  const inner = orExpr.startsWith('(') && orExpr.endsWith(')') ? orExpr.slice(1, -1) : orExpr;
  const clauses = splitTopLevelCommas(inner);
  return clauses.some((clause) => {
    const dotIdx = clause.indexOf('.');
    if (dotIdx === -1) return false;
    const col = clause.slice(0, dotIdx);
    const expr = clause.slice(dotIdx + 1);
    return matchCondition(row, col, expr);
  });
}

const RESERVED_QUERY_PARAMS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

function filterRows(rows, searchParams) {
  const filters = [];
  for (const [key, value] of searchParams.entries()) {
    if (RESERVED_QUERY_PARAMS.has(key)) continue;
    if (key.includes('.')) continue; // nested order/limit/filter handled separately
    filters.push([key, value]);
  }
  if (filters.length === 0) return rows.slice();
  return rows.filter((row) =>
    filters.every(([key, value]) => {
      if (key === 'or') return applyOrFilter(row, value);
      return matchCondition(row, key, value);
    })
  );
}

function sortRows(rows, orderParam) {
  if (!orderParam) return rows;
  const clauses = orderParam
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((clause) => {
      const parts = clause.split('.');
      const column = parts[0].replace(/^"|"$/g, '');
      const dir = parts[1] === 'desc' ? 'desc' : 'asc';
      let nullsFirst = dir === 'desc';
      if (parts[2] === 'nullsfirst') nullsFirst = true;
      else if (parts[2] === 'nullslast') nullsFirst = false;
      return { column, dir, nullsFirst };
    });

  return rows.slice().sort((a, b) => {
    for (const { column, dir, nullsFirst } of clauses) {
      const va = a[column];
      const vb = b[column];
      const aNull = va === null || va === undefined;
      const bNull = vb === null || vb === undefined;
      if (aNull && bNull) continue;
      if (aNull) return nullsFirst ? -1 : 1;
      if (bNull) return nullsFirst ? 1 : -1;
      const cmp = compareValues(va, vb);
      if (cmp !== 0) return dir === 'desc' ? -cmp : cmp;
    }
    return 0;
  });
}

function parseEmbedToken(token) {
  const openIdx = token.indexOf('(');
  const closeIdx = token.lastIndexOf(')');
  const header = token.slice(0, openIdx).trim();
  const innerSelect = token.slice(openIdx + 1, closeIdx).trim();

  let alias = null;
  let targetAndHint = header;
  const colonIdx = header.indexOf(':');
  if (colonIdx !== -1) {
    alias = header.slice(0, colonIdx).trim();
    targetAndHint = header.slice(colonIdx + 1).trim();
  }

  let target = targetAndHint;
  let isInner = false;
  const bangIdx = targetAndHint.indexOf('!');
  if (bangIdx !== -1) {
    target = targetAndHint.slice(0, bangIdx).trim();
    const hint = targetAndHint.slice(bangIdx + 1).trim();
    if (hint === 'inner') isInner = true;
  }

  target = target.replace(/^"|"$/g, '');
  const outputKey = (alias || target).replace(/^"|"$/g, '');
  return { outputKey, target, isInner, innerSelect };
}

function projectRow(tableName, row, selectParam, tables, searchParams) {
  const select = (selectParam || '*').trim();
  if (select === '*') {
    return structuredClone(row);
  }

  const tokens = splitTopLevelCommas(select);
  const out = {};

  for (const token of tokens) {
    if (token === '*') {
      Object.assign(out, structuredClone(row));
      continue;
    }

    if (token.includes('(') && token.endsWith(')')) {
      const { outputKey, target, isInner, innerSelect } = parseEmbedToken(token);
      const rel = RELATIONS[tableName]?.[target];
      if (!rel) {
        out[outputKey] = null;
        continue;
      }

      const localVal = row[rel.localKey];
      const targetRows = tables[rel.targetTable] || [];
      let matched =
        localVal === null || localVal === undefined
          ? []
          : targetRows.filter((candidate) => candidate[rel.foreignKey] === localVal);

      if (searchParams) {
        const orderParam = searchParams.get(`${outputKey}.order`) || searchParams.get(`${target}.order`);
        if (orderParam) matched = sortRows(matched, orderParam);
        const limitParam = searchParams.get(`${outputKey}.limit`) || searchParams.get(`${target}.limit`);
        if (limitParam !== null) matched = matched.slice(0, Number(limitParam));
      }

      if (innerSelect === 'count') {
        out[outputKey] = [{ count: matched.length }];
        continue;
      }

      if (rel.cardinality === 'one') {
        if (matched.length === 0) {
          if (isInner) return null;
          out[outputKey] = null;
        } else {
          const projectedChild = projectRow(rel.targetTable, matched[0], innerSelect || '*', tables, searchParams);
          if (projectedChild === null && isInner) return null;
          out[outputKey] = projectedChild;
        }
      } else {
        if (matched.length === 0 && isInner) return null;
        out[outputKey] = matched
          .map((child) => projectRow(rel.targetTable, child, innerSelect || '*', tables, searchParams))
          .filter((c) => c !== null);
      }
      continue;
    }

    const colonIdx = token.indexOf(':');
    if (colonIdx !== -1) {
      const alias = token.slice(0, colonIdx).trim().replace(/^"|"$/g, '');
      const col = token.slice(colonIdx + 1).trim().replace(/^"|"$/g, '');
      if (col in row) out[alias] = structuredClone(row[col]);
    } else {
      const col = token.replace(/^"|"$/g, '');
      if (col in row) out[col] = structuredClone(row[col]);
    }
  }

  return out;
}

function projectRows(tableName, rows, selectParam, tables, searchParams) {
  return rows
    .map((row) => projectRow(tableName, row, selectParam, tables, searchParams))
    .filter((row) => row !== null);
}

function makeUniqueError(constraintName, cols, row) {
  const vals = cols.map((c) => row[c]).join(', ');
  return {
    code: '23505',
    details: `Key (${cols.join(', ')})=(${vals}) already exists.`,
    hint: null,
    message: `duplicate key value violates unique constraint "${constraintName}"`,
  };
}

function makeSingleRowError(rowCount) {
  return {
    code: 'PGRST116',
    details:
      rowCount === 0
        ? 'The result contains 0 rows'
        : `Results contain ${rowCount} rows, application/vnd.pgrst.object+json requires 1 row`,
    hint: null,
    message: 'JSON object requested, multiple (or no) rows returned',
  };
}

function prepareInsertRow(tableName, rawRow) {
  const defaults = TABLE_DEFAULTS[tableName] ? TABLE_DEFAULTS[tableName]() : {};
  const row = { ...defaults, ...structuredClone(rawRow) };
  if (!TABLES_WITHOUT_AUTO_UUID.has(tableName) && (row.id === undefined || row.id === null)) {
    row.id = crypto.randomUUID();
  }
  if (row.created_at === undefined) {
    row.created_at = new Date().toISOString();
  }
  return row;
}

function checkUniqueViolation(tableName, candidateRow, existingRows, ignoreIndex = -1) {
  if (candidateRow.id !== undefined && candidateRow.id !== null) {
    const pkConflict = existingRows.some((r, idx) => idx !== ignoreIndex && r.id === candidateRow.id);
    if (pkConflict) {
      return makeUniqueError(`${tableName}_pkey`, ['id'], candidateRow);
    }
  }
  const constraints = UNIQUE_CONSTRAINTS[tableName] || [];
  for (const { cols, name } of constraints) {
    if (cols.some((c) => candidateRow[c] === undefined || candidateRow[c] === null)) continue;
    const conflict = existingRows.some(
      (r, idx) => idx !== ignoreIndex && cols.every((c) => r[c] === candidateRow[c])
    );
    if (conflict) {
      return makeUniqueError(name, cols, candidateRow);
    }
  }
  return null;
}

/**
 * Starts an in-memory PostgREST-compatible HTTP server for BlockBid tests.
 */
export async function startFakeSupabaseServer({ port = 0, initialData } = {}) {
  let tables = buildInitialTables(initialData);
  let activeFault = null;

  function ensureTable(tableName) {
    if (!tables[tableName]) {
      tables[tableName] = [];
    }
    return tables[tableName];
  }

  function reset(override) {
    activeFault = null;
    tables = buildInitialTables(initialData, override);
  }

  function setFault(fault) {
    activeFault = fault ? { ...fault } : null;
  }

  function getTable(name) {
    return structuredClone(tables[name] || []);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        return sendEmpty(res, 204);
      }

      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      if (pathname === '/__control/reset' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const override = body && typeof body === 'object' && 'data' in body ? body.data : body;
        reset(override);
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/__control/fault' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const fault = body && typeof body === 'object' && 'fault' in body ? body.fault : body;
        setFault(fault && Object.keys(fault).length > 0 ? fault : null);
        return sendJson(res, 200, { ok: true, fault: activeFault });
      }

      if (pathname === '/__control/state' && req.method === 'GET') {
        return sendJson(res, 200, { tables: structuredClone(tables), fault: activeFault });
      }

      if (!pathname.startsWith('/rest/v1/')) {
        return sendJson(res, 404, { message: 'Not Found' });
      }

      const tableName = decodeURIComponent(pathname.slice('/rest/v1/'.length).replace(/\/+$/, ''));
      const method = (req.method || 'GET').toUpperCase();

      if (activeFault) {
        const matchesTable = !activeFault.table || activeFault.table === tableName;
        const matchesMethod = !activeFault.method || activeFault.method.toUpperCase() === method;
        if (matchesTable && matchesMethod) {
          const faultStatus = activeFault.status || 500;
          const faultMessage = activeFault.message || 'Injected fault';
          const faultCode = activeFault.code || String(faultStatus);
          if (activeFault.once) activeFault = null;
          return sendJson(res, faultStatus, {
            code: faultCode,
            details: null,
            hint: null,
            message: faultMessage,
          });
        }
      }

      const prefer = parsePrefer(req);
      const wantSingle = acceptsSingleObject(req);
      const selectParam = url.searchParams.get('select') || '*';

      if (method === 'GET' || method === 'HEAD') {
        const allRows = ensureTable(tableName);
        let matched = filterRows(allRows, url.searchParams);
        matched = sortRows(matched, url.searchParams.get('order'));

        const projectedAll = projectRows(tableName, matched, selectParam, tables, url.searchParams);
        const totalCount = projectedAll.length;

        const offsetParam = url.searchParams.get('offset');
        const limitParam = url.searchParams.get('limit');
        const start = offsetParam !== null ? Math.max(0, Number(offsetParam)) : 0;
        const end = limitParam !== null ? start + Math.max(0, Number(limitParam)) : undefined;
        const paged = projectedAll.slice(start, end);

        const headers = {};
        if (prefer.count) {
          headers['Content-Range'] =
            method === 'HEAD' || paged.length === 0
              ? `*/${totalCount}`
              : `${start}-${start + paged.length - 1}/${totalCount}`;
        }

        if (method === 'HEAD') {
          return sendEmpty(res, 200, headers);
        }

        if (wantSingle) {
          if (paged.length !== 1) {
            return sendJson(res, 406, makeSingleRowError(paged.length));
          }
          return sendJson(res, 200, paged[0], headers);
        }

        return sendJson(res, 200, paged, headers);
      }

      if (method === 'POST') {
        const body = await readJsonBody(req);
        const incomingRows = Array.isArray(body) ? body : body ? [body] : [];
        const tableRows = ensureTable(tableName);
        const workingCopy = structuredClone(tableRows);
        const affectedRows = [];

        if (prefer.resolution === 'merge-duplicates' || prefer.resolution === 'ignore-duplicates') {
          const onConflictParam = url.searchParams.get('on_conflict') || 'id';
          const conflictCols = onConflictParam
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

          for (const rawRow of incomingRows) {
            const hasAllConflictCols = conflictCols.every(
              (c) => rawRow[c] !== undefined && rawRow[c] !== null
            );
            const existingIdx = hasAllConflictCols
              ? workingCopy.findIndex((r) => conflictCols.every((c) => r[c] === rawRow[c]))
              : -1;

            if (existingIdx !== -1) {
              if (prefer.resolution === 'merge-duplicates') {
                const cleanedPatch = Object.fromEntries(
                  Object.entries(rawRow).filter(([, v]) => v !== undefined)
                );
                const merged = { ...workingCopy[existingIdx], ...cleanedPatch };
                const err = checkUniqueViolation(tableName, merged, workingCopy, existingIdx);
                if (err) return sendJson(res, 409, err);
                workingCopy[existingIdx] = merged;
                affectedRows.push(merged);
              }
            } else {
              const prepared = prepareInsertRow(tableName, rawRow);
              const err = checkUniqueViolation(tableName, prepared, workingCopy);
              if (err) return sendJson(res, 409, err);
              workingCopy.push(prepared);
              affectedRows.push(prepared);
            }
          }
        } else {
          for (const rawRow of incomingRows) {
            const prepared = prepareInsertRow(tableName, rawRow);
            const err = checkUniqueViolation(tableName, prepared, workingCopy);
            if (err) return sendJson(res, 409, err);
            workingCopy.push(prepared);
            affectedRows.push(prepared);
          }
        }

        tables[tableName] = workingCopy;
        const headers = {};
        if (prefer.count) {
          headers['Content-Range'] = `*/${affectedRows.length}`;
        }

        if (!prefer.returnRepresentation) {
          return sendEmpty(res, 201, headers);
        }

        const projected = projectRows(tableName, affectedRows, selectParam, tables, url.searchParams);
        if (wantSingle) {
          if (projected.length !== 1) {
            return sendJson(res, 406, makeSingleRowError(projected.length));
          }
          return sendJson(res, 201, projected[0], headers);
        }
        return sendJson(res, 201, projected, headers);
      }

      if (method === 'PATCH') {
        const patchBody = (await readJsonBody(req)) || {};
        const tableRows = ensureTable(tableName);
        const matchingRows = filterRows(tableRows, url.searchParams);
        const matchSet = new Set(matchingRows);
        const workingCopy = structuredClone(tableRows);
        const updatedRows = [];

        for (let i = 0; i < tableRows.length; i++) {
          if (!matchSet.has(tableRows[i])) continue;
          const merged = { ...workingCopy[i], ...structuredClone(patchBody) };
          const err = checkUniqueViolation(tableName, merged, workingCopy, i);
          if (err) return sendJson(res, 409, err);
          workingCopy[i] = merged;
          updatedRows.push(merged);
        }

        tables[tableName] = workingCopy;
        const headers = {};
        if (prefer.count) {
          headers['Content-Range'] = `*/${updatedRows.length}`;
        }

        if (!prefer.returnRepresentation) {
          return sendEmpty(res, 204, headers);
        }

        const projected = projectRows(tableName, updatedRows, selectParam, tables, url.searchParams);
        if (wantSingle) {
          if (projected.length !== 1) {
            return sendJson(res, 406, makeSingleRowError(projected.length));
          }
          return sendJson(res, 200, projected[0], headers);
        }
        return sendJson(res, 200, projected, headers);
      }

      if (method === 'DELETE') {
        const tableRows = ensureTable(tableName);
        const matchingRows = filterRows(tableRows, url.searchParams);
        const matchSet = new Set(matchingRows);
        const deletedRows = [];
        const remainingRows = [];

        for (const row of tableRows) {
          if (matchSet.has(row)) deletedRows.push(structuredClone(row));
          else remainingRows.push(row);
        }

        tables[tableName] = remainingRows;
        const headers = {};
        if (prefer.count) {
          headers['Content-Range'] = `*/${deletedRows.length}`;
        }

        if (!prefer.returnRepresentation) {
          return sendEmpty(res, 204, headers);
        }

        const projected = projectRows(tableName, deletedRows, selectParam, tables, url.searchParams);
        if (wantSingle) {
          if (projected.length !== 1) {
            return sendJson(res, 406, makeSingleRowError(projected.length));
          }
          return sendJson(res, 200, projected[0], headers);
        }
        return sendJson(res, 200, projected, headers);
      }

      return sendJson(res, 405, { message: `Method ${method} not allowed` });
    } catch (err) {
      return sendJson(res, 500, { message: err?.message || 'Internal Fake PostgREST Error' });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const url = `http://127.0.0.1:${actualPort}`;

  return {
    url,
    port: actualPort,
    reset,
    setFault,
    getTable,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
