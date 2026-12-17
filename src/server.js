import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HindsightEngine } from './hindsightEngine.js';
import { parseMultilingualSurveyResponse } from './voiceNlp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function createAppServer(engine = new HindsightEngine()) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = url.pathname;

      // API Routes
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, service: 'JANSMRITI', households: engine.households.length });
      }

      if (pathname === '/api/dashboard' && req.method === 'GET') {
        return sendJson(res, 200, engine.reflect());
      }

      if (pathname === '/api/households' && req.method === 'GET') {
        const ward = url.searchParams.get('ward') || '';
        const status = url.searchParams.get('status') || '';
        const search = (url.searchParams.get('search') || '').trim().toLowerCase();

        const filtered = engine.households.filter((h) => {
          if (ward && ward !== 'All' && h.wardId !== ward) return false;
          if (status && status !== 'All' && h.status !== status) return false;
          if (search) {
            const hay = `${h.id} ${h.headName} ${h.address} ${h.wardId} ${h.phone}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });

        return sendJson(res, 200, { count: filtered.length, households: filtered });
      }

      if (pathname === '/api/households' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const nextNum = 1101 + engine.households.length;
        const newId = `HH-${nextNum}`;
        const created = {
          id: newId,
          wardId: body.wardId || 'Ward 02',
          headName: body.headName || 'New Resident',
          address: body.address || 'Hyderabad',
          phone: body.phone || '+91 98490 00000',
          preferredLanguage: body.preferredLanguage || 'Telugu',
          smartphoneAccess: body.smartphoneAccess !== false,
          status: 'Verified',
          currentCycle: 1,
          bestVisitWindow: body.bestVisitWindow || 'Weekdays 18:30–20:30',
          failedVisitCount: 0,
          avoidableVisitsSaved: 0,
          questionsAskedLastSurvey: 14,
          questionsSavedLastSurvey: 0,
          migrationNote: 'Newly registered household',
          demographics: {
            familyMembers: Number(body.familyMembers) || 4,
            employedMembers: Number(body.employedMembers) || 2,
            students: Number(body.students) || 1,
            seniorCitizens: Number(body.seniorCitizens) || 0,
            residenceStatus: 'Permanent'
          },
          visitOutcomes: [
            {
              cycle: 1,
              date: new Date().toISOString().slice(0, 10),
              slot: body.bestVisitWindow || 'Weekdays 18:30–20:30',
              outcome: 'Verified',
              reason: 'Smart Household Registration completed',
              enumerator: 'Portal Registration'
            }
          ],
          history: [
            {
              version: 1,
              cycle: 1,
              timestamp: new Date().toISOString(),
              channel: 'Smart Household Registration',
              summary: 'Initial verified registration retained in Hindsight',
              snapshot: {
                familyMembers: Number(body.familyMembers) || 4,
                employedMembers: Number(body.employedMembers) || 2,
                students: Number(body.students) || 1,
                seniorCitizens: Number(body.seniorCitizens) || 0,
                residenceStatus: 'Permanent'
              }
            }
          ],
          flags: []
        };
        engine.households.unshift(created);
        engine.memoryLog.unshift({
          id: `MEM-${String(engine.memoryLog.length + 1).padStart(3, '0')}`,
          timestamp: new Date().toISOString(),
          operation: 'Retain',
          householdId: newId,
          wardId: created.wardId,
          summary: `Smart Household Registration assigned unique ID ${newId} for ${created.headName}.`
        });
        return sendJson(res, 201, { household: created });
      }

      const hhMatch = pathname.match(/^\/api\/households\/(HH-\d+)$/);
      if (hhMatch && req.method === 'GET') {
        const hhId = hhMatch[1];
        const recalled = engine.recall(hhId);
        if (!recalled) return sendJson(res, 404, { error: 'Household not found' });
        const adaptation = engine.adapt(hhId);
        return sendJson(res, 200, { ...recalled, adaptation });
      }

      const verifyMatch = pathname.match(/^\/api\/households\/(HH-\d+)\/verify$/);
      if (verifyMatch && req.method === 'POST') {
        const hhId = verifyMatch[1];
        const body = await readJsonBody(req);
        const result = engine.retain(hhId, body);
        if (!result) return sendJson(res, 404, { error: 'Household not found' });
        const hh = result.household;
        const cloudSync = await engine.syncEventToCloud(
          `Verified census update for ${hh.id} (${hh.headName}, ${hh.wardId}): ${hh.demographics.familyMembers} family members (was ${result.previous.familyMembers}), ${hh.demographics.employedMembers} employed (was ${result.previous.employedMembers}), ${hh.demographics.students} students, ${hh.demographics.seniorCitizens} senior citizens. Channel: ${body.channel || 'Survey'}. Summary: ${body.summary || 'Verified'}. Best visit window: ${hh.bestVisitWindow}.`,
          'household-verification',
          { householdId: hh.id, wardId: hh.wardId, cycle: String(hh.currentCycle) }
        );
        return sendJson(res, 200, { ...result, cloudSync });
      }

      const feedbackMatch = pathname.match(/^\/api\/households\/(HH-\d+)\/feedback$/);
      if (feedbackMatch && req.method === 'POST') {
        const hhId = feedbackMatch[1];
        const body = await readJsonBody(req);
        const result = engine.feedback(hhId, body);
        if (!result) return sendJson(res, 404, { error: 'Household not found' });
        const cloudSync = await engine.syncEventToCloud(
          `Enumerator feedback on ${hhId} (${result.household.wardId}): ${result.message}`,
          'enumerator-feedback',
          { householdId: hhId, wardId: result.household.wardId }
        );
        return sendJson(res, 200, { ...result, cloudSync });
      }

      if (pathname === '/api/voice-parse' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const hh = engine.getHousehold(body.householdId || 'HH-1042');
        if (!hh) return sendJson(res, 404, { error: 'Household not found' });
        const parsed = parseMultilingualSurveyResponse(body.text || '', hh, body.language || hh.preferredLanguage);
        return sendJson(res, 200, parsed);
      }

      if (pathname === '/api/sync-offline' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const items = Array.isArray(body.items) ? body.items : [];
        const synced = [];
        for (const item of items) {
          const resItem = engine.retain(item.householdId, {
            demographics: item.demographics,
            channel: 'Offline Field Sync',
            summary: item.summary || 'Synchronized offline assisted-enumeration update',
            enumerator: 'Offline Sync Engine'
          });
          if (resItem) {
            synced.push(resItem.household.id);
            await engine.syncEventToCloud(
              `Offline sync for ${resItem.household.id}: ${resItem.household.demographics.familyMembers} members, ${resItem.household.demographics.employedMembers} employed.`,
              'offline-sync',
              { householdId: resItem.household.id }
            );
          }
        }
        return sendJson(res, 200, { syncedCount: synced.length, syncedHouseholds: synced });
      }

      if (pathname === '/api/demo/reset-1042' && req.method === 'POST') {
        const household = engine.resetHousehold1042();
        return sendJson(res, 200, { household });
      }

      // Hindsight Cloud Configuration & Live Queries
      if (pathname === '/api/hindsight/config' && req.method === 'GET') {
        return sendJson(res, 200, engine.cloud.getPublicStatus());
      }

      if (pathname === '/api/hindsight/config' && req.method === 'POST') {
        const body = await readJsonBody(req);
        engine.cloud.configure({
          baseUrl: body.baseUrl,
          apiKey: body.apiKey,
          bankId: body.bankId
        });
        if (!engine.cloud.isConfigured()) {
          return sendJson(res, 400, { error: 'Both API Key and Bank ID are required.' });
        }
        await engine.cloud.ensureBank();
        return sendJson(res, 200, { verified: true, status: engine.cloud.getPublicStatus() });
      }

      if (pathname === '/api/hindsight/disconnect' && req.method === 'POST') {
        engine.cloud.configure({ apiKey: '' });
        return sendJson(res, 200, { status: engine.cloud.getPublicStatus() });
      }

      if (pathname === '/api/hindsight/seed' && req.method === 'POST') {
        const seeded = await engine.seedCloudBank();
        return sendJson(res, 200, { ...seeded, status: engine.cloud.getPublicStatus() });
      }

      if (pathname === '/api/hindsight/recall-query' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const query = (body.query || '').trim();
        if (!query) return sendJson(res, 400, { error: 'Query is required.' });
        const result = await engine.queryRecall(query);
        return sendJson(res, 200, { ...result, status: engine.cloud.getPublicStatus() });
      }

      if (pathname === '/api/hindsight/reflect-query' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const query = (body.query || '').trim();
        if (!query) return sendJson(res, 400, { error: 'Query is required.' });
        const result = await engine.queryReflect(query);
        return sendJson(res, 200, { ...result, status: engine.cloud.getPublicStatus() });
      }

      // Static File Serving
      const safePath = pathname === '/' ? '/index.html' : pathname;
      const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
      if (!resolved.startsWith(PUBLIC_DIR)) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }

      try {
        const data = await fs.readFile(resolved);
        const ext = path.extname(resolved);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        res.end(data);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      }
    } catch (err) {
      sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  });

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4100);
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`JANSMRITI platform running at http://127.0.0.1:${port}`);
  });
}
