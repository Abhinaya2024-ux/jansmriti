import test from 'node:test';
import assert from 'node:assert/strict';
import { HindsightEngine } from '../src/hindsightEngine.js';
import { HindsightCloudClient } from '../src/hindsightCloud.js';
import { parseMultilingualSurveyResponse } from '../src/voiceNlp.js';
import { createAppServer } from '../src/server.js';

test('generates 100 synthetic Hyderabad households including Household #1042', () => {
  const engine = new HindsightEngine();
  assert.equal(engine.households.length, 100);

  const hh1042 = engine.getHousehold('HH-1042');
  assert.ok(hh1042, 'HH-1042 should exist');
  assert.equal(hh1042.demographics.familyMembers, 5);
  assert.equal(hh1042.demographics.employedMembers, 2);
  assert.equal(hh1042.demographics.students, 2);
  assert.equal(hh1042.demographics.seniorCitizens, 1);
});

test('multilingual NLP extracts Household #1042 Bengaluru migration + job delta in English, Telugu, and Hindi', () => {
  const engine = new HindsightEngine();
  const hh1042 = engine.getHousehold('HH-1042');

  const en = parseMultilingualSurveyResponse(
    'One family member moved to Bengaluru, and another got a job.',
    hh1042,
    'English'
  );
  assert.equal(en.proposedDemographics.familyMembers, 4);
  assert.equal(en.proposedDemographics.employedMembers, 3);
  assert.equal(en.delta.migrationDestination, 'Bengaluru');

  const te = parseMultilingualSurveyResponse(
    'ఒక కుటుంబ సభ్యుడు బెంగళూరుకు వెళ్లారు, మరొకరికి ఉద్యోగం వచ్చింది.',
    hh1042,
    'Telugu'
  );
  assert.equal(te.proposedDemographics.familyMembers, 4);
  assert.equal(te.proposedDemographics.employedMembers, 3);

  const hi = parseMultilingualSurveyResponse(
    'एक सदस्य बेंगलुरु चला गया, और दूसरे को नौकरी मिल गई।',
    hh1042,
    'Hindi'
  );
  assert.equal(hi.proposedDemographics.familyMembers, 4);
  assert.equal(hi.proposedDemographics.employedMembers, 3);
});

test('Hindsight 5 operations (Recall, Adapt, Retain, Feedback, Reflect) operate end-to-end', () => {
  const engine = new HindsightEngine();
  const adapted = engine.adapt('HH-1042');
  assert.equal(adapted.skippedFieldsCount, 11);
  assert.equal(adapted.targetedQuestions.length, 3);

  const retained = engine.retain('HH-1042', {
    demographics: { familyMembers: 4, employedMembers: 3, students: 2, seniorCitizens: 1, residenceStatus: 'Active (1 relocated to Bengaluru)' },
    channel: 'AI Voice Assistant (Telugu)',
    summary: 'Verified #1042 migration & job update'
  });
  assert.equal(retained.household.status, 'Verified');
  assert.equal(retained.household.history.length, 2);
  assert.equal(retained.memoryEvent.operation, 'Retain');

  const reflected = engine.reflect();
  assert.equal(reflected.cycleBenchmark.length, 3);
  assert.equal(reflected.wardProgress.length, 4);
  assert.ok(reflected.openAnomalies.length >= 3);

  const firstFlag = reflected.openAnomalies[0];
  const fb = engine.feedback(firstFlag.householdId, { flagId: firstFlag.id, action: 'merge' });
  assert.ok(fb.message.includes('Resolved & Merged'));
});

test('HTTP server serves dashboard, voice-parse, verify, and static index.html', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('JANSMRITI'));

    const dashRes = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.summary.registeredHouseholds, 100);

    const parseRes = await fetch(`${baseUrl}/api/voice-parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        householdId: 'HH-1042',
        text: 'One family member moved to Bengaluru, and another got a job.',
        language: 'English'
      })
    });
    assert.equal(parseRes.status, 200);
    const parsed = await parseRes.json();
    assert.equal(parsed.proposedDemographics.familyMembers, 4);
    assert.equal(parsed.proposedDemographics.employedMembers, 3);

    const resetRes = await fetch(`${baseUrl}/api/demo/reset-1042`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const resetData = await resetRes.json();
    assert.equal(resetData.household.demographics.familyMembers, 5);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('HindsightCloudClient masks API key and executes retain, recall, and reflect REST calls', async () => {
  const calls = [];
  const mockFetch = async (url, options) => {
    calls.push({ url, method: options.method, headers: options.headers, body: JSON.parse(options.body) });
    if (url.endsWith('/memories')) {
      return new Response(JSON.stringify({ success: true, items_count: 1 }), { status: 200 });
    }
    if (url.endsWith('/memories/recall')) {
      return new Response(JSON.stringify({ results: [{ text: 'HH-1042 moved 1 member to Bengaluru' }] }), { status: 200 });
    }
    if (url.endsWith('/reflect')) {
      return new Response(JSON.stringify({ text: 'Ward 02 visits perform best in evenings.' }), { status: 200 });
    }
    return new Response(JSON.stringify({ bank_id: 'jansmriti-hyderabad' }), { status: 200 });
  };

  const cloud = new HindsightCloudClient({
    baseUrl: 'https://api.hindsight.vectorize.io',
    apiKey: 'hsk_test_secret_9876',
    bankId: 'jansmriti-hyderabad',
    fetchImpl: mockFetch
  });

  const pub = cloud.getPublicStatus();
  assert.equal(pub.connected, true);
  assert.ok(!pub.maskedKey.includes('secret'), 'API key must be masked in public status');

  const engine = new HindsightEngine({ cloudClient: cloud });
  const seed = await engine.seedCloudBank();
  assert.equal(seed.seededCount, 19);

  const recall = await engine.queryRecall('HH-1042');
  assert.equal(recall.source, 'hindsight-cloud');
  assert.equal(recall.result.results[0].text, 'HH-1042 moved 1 member to Bengaluru');

  const reflect = await engine.queryReflect('Ward 02 schedule');
  assert.equal(reflect.source, 'hindsight-cloud');
  assert.ok(reflect.result.text.includes('Ward 02'));

  assert.equal(calls[0].headers.Authorization, 'Bearer hsk_test_secret_9876');
  assert.ok(calls.some((c) => c.url.endsWith('/v1/default/banks/jansmriti-hyderabad/memories')));
  assert.ok(calls.some((c) => c.url.endsWith('/v1/default/banks/jansmriti-hyderabad/memories/recall')));
  assert.ok(calls.some((c) => c.url.endsWith('/v1/default/banks/jansmriti-hyderabad/reflect')));
});

test('HTTP server exposes Hindsight Cloud config and local fallback recall/reflect endpoints', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const cfgRes = await fetch(`${baseUrl}/api/hindsight/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    assert.equal(cfg.connected, false);

    const recallRes = await fetch(`${baseUrl}/api/hindsight/recall-query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'HH-1042' })
    });
    assert.equal(recallRes.status, 200);
    const recall = await recallRes.json();
    assert.equal(recall.source, 'local-fallback');
    assert.ok(recall.result.results.length > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
