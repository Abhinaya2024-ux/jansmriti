import { WARDS, createFeaturedHousehold1042, generateSyntheticDataset } from './dataGenerator.js';
import { HindsightCloudClient } from './hindsightCloud.js';

/**
 * Hindsight Operational Memory Engine for JANSMRITI.
 * Implements the 5 core operations locally AND syncs with Hindsight Cloud when configured:
 *   1. retain   — store verified survey deltas, visit outcomes, and corrections
 *   2. recall   — retrieve household history, prior answers, and availability windows
 *   3. reflect  — synthesize ward-level patterns, avoidable visits, and anomalies
 *   4. feedback — incorporate enumerator resolutions and duplicate merges
 *   5. adapt    — generate tailored delta questionnaires & visit slot recommendations
 */
export class HindsightEngine {
  constructor({ cloudClient = new HindsightCloudClient() } = {}) {
    this.cloud = cloudClient;
    this.resetAll();
  }

  resetAll() {
    this.households = generateSyntheticDataset();
    this.memoryLog = [];
    this.bootstrapInitialMemories();
  }

  bootstrapInitialMemories() {
    // Seed Hindsight operational memory entries reflecting Cycles 1-3 across the 100 households
    this.memoryLog.push(
      {
        id: 'MEM-001',
        timestamp: '2024-11-14T19:15:00+05:30',
        operation: 'Retain',
        householdId: 'HH-1042',
        wardId: 'Ward 02',
        summary: 'Retained Cycle 1 baseline for HH-1042 (5 members, 2 employed, 2 students, 1 senior) and learned weekday 18:30–20:30 availability after missed morning visit.'
      },
      {
        id: 'MEM-002',
        timestamp: '2025-10-09T20:10:00+05:30',
        operation: 'Reflect',
        householdId: 'WARD-02',
        wardId: 'Ward 02',
        summary: 'Reflected across Ward 02: 64% of missed visits occurred between 10:00–13:00 on weekdays. Shifted IT-corridor visits to evenings/weekends.'
      },
      {
        id: 'MEM-003',
        timestamp: '2025-10-12T11:20:00+05:30',
        operation: 'Recall',
        householdId: 'HH-1042',
        wardId: 'Ward 02',
        summary: 'Recalled prior verified composition for HH-1042 to skip 11 unchanged baseline fields and ask 3 targeted delta questions.'
      },
      {
        id: 'MEM-004',
        timestamp: '2026-12-05T15:40:00+05:30',
        operation: 'Feedback',
        householdId: 'HH-1056',
        wardId: 'Ward 02',
        summary: 'Flagged demographic role mismatch and cross-ward phone match for human enumerator approval before memory retention.'
      },
      {
        id: 'MEM-005',
        timestamp: '2026-12-10T09:00:00+05:30',
        operation: 'Adaptation',
        householdId: 'WARD-ALL',
        wardId: 'All Wards',
        summary: 'Adapted Cycle 3 survey strategy: prioritized multilingual Telugu/Hindi voice self-enumeration for verified smartphone households, saving 128 projected repeat visits at city scale.'
      }
    );
  }

  getHousehold(id) {
    return this.households.find((h) => h.id === id) || null;
  }

  /**
   * 1. RETAIN — Persist verified household delta and visit outcome with versioning.
   */
  retain(householdId, { demographics, channel, summary, enumerator = 'AI Voice / Enumerator Verified', visitSlot = null, migrationNote = null }) {
    const hh = this.getHousehold(householdId);
    if (!hh) return null;

    const prev = { ...hh.demographics };
    hh.demographics = {
      familyMembers: Number(demographics.familyMembers),
      employedMembers: Number(demographics.employedMembers),
      students: Number(demographics.students),
      seniorCitizens: Number(demographics.seniorCitizens),
      residenceStatus: demographics.residenceStatus || hh.demographics.residenceStatus
    };

    const nextVersion = hh.history.length + 1;
    const nextCycle = Math.max(hh.currentCycle, hh.history.length >= 2 ? 3 : 2);
    const nowIso = new Date().toISOString();

    hh.status = 'Verified';
    hh.currentCycle = nextCycle;
    if (visitSlot) hh.bestVisitWindow = visitSlot;
    if (migrationNote) hh.migrationNote = migrationNote;
    hh.questionsAskedLastSurvey = 3;
    hh.questionsSavedLastSurvey = 11;
    hh.avoidableVisitsSaved += 1;

    hh.history.push({
      version: nextVersion,
      cycle: nextCycle,
      timestamp: nowIso,
      channel: channel || 'Multilingual AI Voice',
      summary: summary || `Verified delta update (Members ${prev.familyMembers}→${hh.demographics.familyMembers}, Employed ${prev.employedMembers}→${hh.demographics.employedMembers})`,
      snapshot: { ...hh.demographics }
    });

    hh.visitOutcomes.push({
      cycle: nextCycle,
      date: nowIso.slice(0, 10),
      slot: visitSlot || hh.bestVisitWindow,
      outcome: 'Verified',
      reason: summary || 'Delta verified and retained in Hindsight',
      enumerator
    });

    // Check if new demographics trigger an automatic consistency warning
    const roleSum = hh.demographics.employedMembers + hh.demographics.students + hh.demographics.seniorCitizens;
    if (roleSum > hh.demographics.familyMembers + 1) {
      hh.flags.push({
        id: `ANOM-${hh.id}-${Date.now()}`,
        type: 'Demographic Inconsistency',
        severity: 'medium',
        confidence: 0.91,
        relatedHouseholdId: null,
        description: `Role total (${roleSum}) exceeds family members (${hh.demographics.familyMembers}) after recent update.`,
        status: 'Open'
      });
    }

    const memEntry = {
      id: `MEM-${String(this.memoryLog.length + 1).padStart(3, '0')}`,
      timestamp: nowIso,
      operation: 'Retain',
      householdId: hh.id,
      wardId: hh.wardId,
      summary: `Retained v${nextVersion} for ${hh.id}: ${hh.demographics.familyMembers} members, ${hh.demographics.employedMembers} employed (${channel || 'AI Assistant'}).`
    };
    this.memoryLog.unshift(memEntry);

    return { household: hh, previous: prev, memoryEvent: memEntry };
  }

  /**
   * 2. RECALL — Retrieve household's remembered baseline, visit outcomes & flags.
   */
  recall(householdId) {
    const hh = this.getHousehold(householdId);
    if (!hh) return null;

    const failedVisits = hh.visitOutcomes.filter((v) => v.outcome === 'Missed');
    const verifiedVisits = hh.visitOutcomes.filter((v) => v.outcome === 'Verified');
    const openFlags = hh.flags.filter((f) => f.status === 'Open');

    return {
      household: hh,
      recalledContext: {
        baselineVersion: hh.history[hh.history.length - 1],
        totalVersions: hh.history.length,
        preferredLanguage: hh.preferredLanguage,
        confirmedAvailability: hh.bestVisitWindow,
        pastMissedVisits: failedVisits.length,
        pastVerifiedVisits: verifiedVisits.length,
        openAnomalies: openFlags,
        questionsSkipped: 11,
        questionsRemaining: 3
      }
    };
  }

  /**
   * 3. REFLECT — Synthesize ward & system-level patterns from accumulated experience.
   */
  reflect() {
    const totalHouseholds = this.households.length;
    const verifiedHouseholds = this.households.filter((h) => h.status === 'Verified').length;
    const pendingHouseholds = totalHouseholds - verifiedHouseholds;
    const totalPopulation = this.households.reduce((sum, h) => sum + h.demographics.familyMembers, 0);
    const totalEmployed = this.households.reduce((sum, h) => sum + h.demographics.employedMembers, 0);
    const totalStudents = this.households.reduce((sum, h) => sum + h.demographics.students, 0);
    const totalSeniors = this.households.reduce((sum, h) => sum + h.demographics.seniorCitizens, 0);
    const outMigrants = this.households.filter((h) => h.demographics.residenceStatus.includes('Relocated') || h.demographics.residenceStatus.includes('Out-Migrant') || h.migrationNote.includes('Bengaluru')).length;

    const openAnomalies = [];
    for (const h of this.households) {
      for (const flag of h.flags) {
        if (flag.status === 'Open') {
          openAnomalies.push({ ...flag, householdId: h.id, wardId: h.wardId, headName: h.headName });
        }
      }
    }

    const wardProgress = WARDS.map((w) => {
      const wardHH = this.households.filter((h) => h.wardId === w.id);
      const verified = wardHH.filter((h) => h.status === 'Verified').length;
      const population = wardHH.reduce((s, h) => s + h.demographics.familyMembers, 0);
      const missedTotal = wardHH.reduce((s, h) => s + h.failedVisitCount, 0);
      const savedTotal = wardHH.reduce((s, h) => s + h.avoidableVisitsSaved, 0);
      return {
        id: w.id,
        name: w.name,
        dominantProfile: w.dominantProfile,
        total: wardHH.length,
        verified,
        pending: wardHH.length - verified,
        completionPct: Math.round((verified / wardHH.length) * 100),
        population,
        missedVisitsLearnedFrom: missedTotal,
        avoidableVisitsSaved: savedTotal
      };
    });

    const avoidableVisitsTotal = this.households.reduce((s, h) => s + h.avoidableVisitsSaved, 0);

    // 3-Cycle Benchmark Comparison (100 Households: Hindsight-Enabled vs Memory-Disabled)
    const cycleBenchmark = [
      {
        cycle: 'Cycle 1 (Baseline)',
        hindsightAvgQuestions: 14.0,
        baselineAvgQuestions: 14.0,
        hindsightFailedVisits: 44,
        baselineFailedVisits: 44,
        hindsightAvgMinutes: 16.5,
        baselineAvgMinutes: 16.5,
        hindsightDuplicateRatePct: 4.0,
        baselineDuplicateRatePct: 6.0
      },
      {
        cycle: 'Cycle 2 (Delta Recall)',
        hindsightAvgQuestions: 4.2,
        baselineAvgQuestions: 14.0,
        hindsightFailedVisits: 14,
        baselineFailedVisits: 42,
        hindsightAvgMinutes: 5.4,
        baselineAvgMinutes: 16.2,
        hindsightDuplicateRatePct: 1.5,
        baselineDuplicateRatePct: 6.8
      },
      {
        cycle: 'Cycle 3 (Full Adaptation)',
        hindsightAvgQuestions: 3.1,
        baselineAvgQuestions: 14.0,
        hindsightFailedVisits: 6,
        baselineFailedVisits: 43,
        hindsightAvgMinutes: 3.8,
        baselineAvgMinutes: 16.4,
        hindsightDuplicateRatePct: 0.4,
        baselineDuplicateRatePct: 7.5
      }
    ];

    const learningCurve = [
      { stage: '1st Survey', title: 'Full Baseline Capture', behaviour: 'Asks all 14 required demographic & housing questions', questions: 14 },
      { stage: '2nd Survey', title: 'Delta Recall', behaviour: 'Recalls prior verified record and asks only change questions', questions: 4 },
      { stage: '3rd Survey', title: 'Visit Scheduling', behaviour: 'Remembers missed morning visits & schedules confirmed evening/weekend slots', questions: 3 },
      { stage: '4th Survey', title: 'Anomaly Detection', behaviour: 'Flags recurring demographic mismatches & cross-ward duplicates for human review', questions: 3 },
      { stage: '5th Survey', title: 'Strategic Adaptation', behaviour: 'Recommends voice self-enumeration vs. assisted officer visits per household profile', questions: 2 }
    ];

    return {
      summary: {
        totalPopulation,
        registeredHouseholds: totalHouseholds,
        verifiedHouseholds,
        pendingHouseholds,
        completionPct: Math.round((verifiedHouseholds / totalHouseholds) * 100),
        totalEmployed,
        totalStudents,
        totalSeniors,
        outMigrants,
        avoidableVisitsSaved: avoidableVisitsTotal,
        openAnomaliesCount: openAnomalies.length
      },
      cityScaleDemoBenchmark: {
        label: 'City-Scale Municipal Benchmark (Illustrative 3,120-Household Ward Cluster)',
        totalPopulation: 12480,
        registeredHouseholds: 3120,
        verifiedHouseholds: 2652,
        pendingHouseholds: 468,
        completionPct: 85,
        wardProgress: [
          { id: 'Ward 01', completionPct: 95 },
          { id: 'Ward 02', completionPct: 82 },
          { id: 'Ward 03', completionPct: 76 },
          { id: 'Ward 04', completionPct: 87 }
        ],
        avoidableRepeatVisits: 128,
        potentialDuplicates: 23
      },
      wardProgress,
      openAnomalies,
      cycleBenchmark,
      learningCurve,
      memoryLog: this.memoryLog.slice(0, 25)
    };
  }

  /**
   * 4. FEEDBACK — Record enumerator approval, duplicate merge, or visit outcome.
   */
  feedback(householdId, { action, flagId = null, note = '', visitOutcome = null, visitSlot = null }) {
    const hh = this.getHousehold(householdId);
    if (!hh) return null;

    const nowIso = new Date().toISOString();
    let message = '';

    if (flagId) {
      const flag = hh.flags.find((f) => f.id === flagId);
      if (flag) {
        flag.status = action === 'dismiss' ? 'Dismissed (Verified Unique)' : 'Resolved & Merged';
        flag.resolvedAt = nowIso;
        flag.resolutionNote = note || 'Reviewed and approved by field enumerator';
        if (hh.flags.every((f) => f.status !== 'Open')) {
          hh.status = 'Verified';
        }
        message = `${flag.type} on ${hh.id} marked as "${flag.status}"`;
      }
    } else if (visitOutcome) {
      hh.visitOutcomes.push({
        cycle: hh.currentCycle,
        date: nowIso.slice(0, 10),
        slot: visitSlot || hh.bestVisitWindow,
        outcome: visitOutcome,
        reason: note || (visitOutcome === 'Missed' ? 'Resident unavailable — rescheduling via Hindsight' : 'Verified during scheduled visit'),
        enumerator: 'Field Enumerator'
      });
      if (visitOutcome === 'Missed') {
        hh.failedVisitCount += 1;
        // Adapt best window away from weekday morning if missed
        if (hh.bestVisitWindow.includes('08:00') || (visitSlot || '').includes('10:')) {
          hh.bestVisitWindow = 'Weekdays 18:30–20:30';
        }
        message = `Logged missed visit for ${hh.id}. Hindsight adapted recommended slot to ${hh.bestVisitWindow}.`;
      } else {
        hh.status = 'Verified';
        hh.avoidableVisitsSaved += 1;
        message = `Logged successful visit for ${hh.id} during ${visitSlot || hh.bestVisitWindow}.`;
      }
    }

    const memEntry = {
      id: `MEM-${String(this.memoryLog.length + 1).padStart(3, '0')}`,
      timestamp: nowIso,
      operation: 'Feedback',
      householdId: hh.id,
      wardId: hh.wardId,
      summary: message || `Enumerator feedback recorded for ${hh.id}`
    };
    this.memoryLog.unshift(memEntry);

    return { household: hh, memoryEvent: memEntry, message };
  }

  /**
   * 5. ADAPT — Generate targeted delta questionnaire & visit plan for a household.
   */
  adapt(householdId) {
    const recalled = this.recall(householdId);
    if (!recalled) return null;
    const { household, recalledContext } = recalled;

    const skippedFields = [
      `Household Identifier (${household.id})`,
      `Ward & Street Address (${household.address})`,
      `Head of Household (${household.headName})`,
      `Primary Language (${household.preferredLanguage})`,
      `Prior Baseline Composition (${household.demographics.familyMembers} members)`,
      `Prior Employment Count (${household.demographics.employedMembers})`,
      `Prior Student Count (${household.demographics.students})`,
      `Prior Senior Citizen Count (${household.demographics.seniorCitizens})`,
      'Dwelling Ownership & Structure Type',
      'Drinking Water & Sanitation Access',
      'Electricity & LPG Connection Status'
    ];

    const targetedQuestions = [
      {
        id: 'Q-DELTA-1',
        prompt: `Since the Cycle ${household.history[household.history.length - 1]?.cycle || 1} record (${household.demographics.familyMembers} members), has anyone moved out, migrated for work/study, or joined the household?`,
        reason: 'Hindsight Recall skips unchanged baseline and isolates migration delta'
      },
      {
        id: 'Q-DELTA-2',
        prompt: `Has the number of employed resident members (${household.demographics.employedMembers}) or students (${household.demographics.students}) changed?`,
        reason: 'Focuses on dynamic economic/education status'
      },
      {
        id: 'Q-DELTA-3',
        prompt: recalledContext.openAnomalies.length > 0
          ? `Verification needed: ${recalledContext.openAnomalies[0].description}`
          : `Confirm preferred contact channel (${household.smartphoneAccess ? 'Multilingual Voice Self-Check' : 'Assisted Field Visit during ' + household.bestVisitWindow}).`,
        reason: recalledContext.openAnomalies.length > 0 ? 'Anomaly resolution flagged by Hindsight Reflect' : 'Channel & schedule adaptation'
      }
    ];

    const channelStrategy = household.smartphoneAccess
      ? `Send ${household.preferredLanguage} AI Voice / Citizen Self-Enumeration prompt first; dispatch officer only if unresponsive.`
      : `Schedule Assisted Enumerator Visit (${household.bestVisitWindow}) — household has no smartphone access.`;

    return {
      householdId: household.id,
      recommendedVisitWindow: household.bestVisitWindow,
      channelStrategy,
      skippedFieldsCount: skippedFields.length,
      skippedFields,
      targetedQuestions,
      pastMissedVisits: recalledContext.pastMissedVisits,
      openAnomalies: recalledContext.openAnomalies
    };
  }

  /**
   * Resets Household #1042 back to Cycle 1 Pending state so the user can replay
   * the live Hyderabad #1042 demonstration cleanly.
   */
  resetHousehold1042() {
    const idx = this.households.findIndex((h) => h.id === 'HH-1042');
    const fresh1042 = createFeaturedHousehold1042();
    if (idx !== -1) {
      this.households[idx] = fresh1042;
    } else {
      this.households.unshift(fresh1042);
    }
    this.memoryLog.unshift({
      id: `MEM-${String(this.memoryLog.length + 1).padStart(3, '0')}`,
      timestamp: new Date().toISOString(),
      operation: 'Recall',
      householdId: 'HH-1042',
      wardId: 'Ward 02',
      summary: 'Reset HH-1042 demo state to Cycle 1 baseline (5 members, 2 employed, 2 students, 1 senior) for live replay.'
    });
    return fresh1042;
  }

  /**
   * Formats a household or operational event as a rich Hindsight memory item
   * and pushes it to Hindsight Cloud if configured.
   */
  async syncEventToCloud(content, context = 'jansmriti-census', metadata = {}) {
    if (!this.cloud.isConfigured()) {
      return { synced: false, reason: 'not-configured' };
    }
    try {
      const response = await this.cloud.retain([
        {
          content,
          context,
          metadata
        }
      ]);
      return { synced: true, response };
    } catch (err) {
      return { synced: false, error: err.message };
    }
  }

  /**
   * Seeds key synthetic households (including HH-1042), ward-level patterns,
   * and open anomalies into the connected Hindsight Cloud memory bank.
   */
  async seedCloudBank() {
    if (!this.cloud.isConfigured()) {
      throw new Error('Connect a Hindsight Cloud API key first.');
    }
    await this.cloud.ensureBank();

    const summary = this.reflect();
    const hh1042 = this.getHousehold('HH-1042');
    const items = [];

    if (hh1042) {
      items.push({
        content: `Household ${hh1042.id} in ${hh1042.wardId} (${hh1042.address}), head ${hh1042.headName}, preferred language ${hh1042.preferredLanguage}. Cycle 1 baseline: ${hh1042.demographics.familyMembers} family members, ${hh1042.demographics.employedMembers} employed, ${hh1042.demographics.students} students, ${hh1042.demographics.seniorCitizens} senior citizen. Missed weekday 11:00 AM visit on 2024-11-10; confirmed best visit window is ${hh1042.bestVisitWindow}.`,
        context: 'household-baseline',
        metadata: { householdId: hh1042.id, wardId: hh1042.wardId }
      });
    }

    for (const w of summary.wardProgress) {
      items.push({
        content: `${w.name} (${w.dominantProfile}): ${w.verified}/${w.total} households verified (${w.completionPct}%), population ${w.population}. Learned from ${w.missedVisitsLearnedFrom} missed daytime visits and saved ${w.avoidableVisitsSaved} repeat visits using evening/weekend availability.`,
        context: 'ward-analytics',
        metadata: { wardId: w.id }
      });
    }

    for (const hh of this.households.slice(1, 15)) {
      items.push({
        content: `Household ${hh.id} (${hh.headName}, ${hh.wardId}, ${hh.preferredLanguage}): ${hh.demographics.familyMembers} members, ${hh.demographics.employedMembers} employed, ${hh.demographics.students} students, ${hh.demographics.seniorCitizens} seniors. Status: ${hh.status}. Best visit window: ${hh.bestVisitWindow}. Migration note: ${hh.migrationNote}.`,
        context: 'household-sample',
        metadata: { householdId: hh.id, wardId: hh.wardId }
      });
    }

    const retainRes = await this.cloud.retain(items);
    this.memoryLog.unshift({
      id: `MEM-${String(this.memoryLog.length + 1).padStart(3, '0')}`,
      timestamp: new Date().toISOString(),
      operation: 'Retain',
      householdId: 'CLOUD-BANK',
      wardId: 'All Wards',
      summary: `Seeded ${items.length} household & ward memory records into Hindsight Cloud bank "${this.cloud.bankId}".`
    });
    return { seededCount: items.length, bankId: this.cloud.bankId, retainRes };
  }

  /**
   * Queries Hindsight Cloud Recall (or falls back locally with explicit source tag).
   */
  async queryRecall(query) {
    if (this.cloud.isConfigured()) {
      const result = await this.cloud.recall(query, { budget: 'mid' });
      this.memoryLog.unshift({
        id: `MEM-${String(this.memoryLog.length + 1).padStart(3, '0')}`,
        timestamp: new Date().toISOString(),
        operation: 'Recall',
        householdId: 'CLOUD-BANK',
        wardId: 'All Wards',
        summary: `Hindsight Cloud Recall query: "${query}"`
      });
      return { source: 'hindsight-cloud', bankId: this.cloud.bankId, query, result };
    }

    // Local fallback search across retained memory logs & matching households
    const q = query.toLowerCase();
    const matchedMemories = this.memoryLog.filter(
      (m) => m.summary.toLowerCase().includes(q) || m.householdId.toLowerCase().includes(q)
    );
    const matchedHH = this.households
      .filter((h) => `${h.id} ${h.headName} ${h.wardId} ${h.migrationNote} ${h.bestVisitWindow}`.toLowerCase().includes(q))
      .slice(0, 5)
      .map((h) => ({
        text: `${h.id} (${h.headName}, ${h.wardId}): ${h.demographics.familyMembers} members, ${h.demographics.employedMembers} employed. Best slot: ${h.bestVisitWindow}. ${h.migrationNote}.`
      }));

    return {
      source: 'local-fallback',
      bankId: this.cloud.bankId,
      query,
      result: {
        results: [
          ...matchedMemories.slice(0, 5).map((m) => ({ text: `[${m.operation} ${m.householdId}] ${m.summary}` })),
          ...matchedHH
        ]
      }
    };
  }

  /**
   * Queries Hindsight Cloud Reflect (or synthesizes locally when offline/unconfigured).
   */
  async queryReflect(query) {
    if (this.cloud.isConfigured()) {
      const result = await this.cloud.reflect(query, { budget: 'mid' });
      this.memoryLog.unshift({
        id: `MEM-${String(this.memoryLog.length + 1).padStart(3, '0')}`,
        timestamp: new Date().toISOString(),
        operation: 'Reflect',
        householdId: 'CLOUD-BANK',
        wardId: 'All Wards',
        summary: `Hindsight Cloud Reflect synthesis: "${query}"`
      });
      return { source: 'hindsight-cloud', bankId: this.cloud.bankId, query, result };
    }

    const dash = this.reflect();
    const hh1042 = this.getHousehold('HH-1042');
    const localAnswer =
      `[Local Engine Synthesis — connect Hindsight Cloud API key for live LLM reflection]\n` +
      `• Overall completion: ${dash.summary.verifiedHouseholds}/${dash.summary.registeredHouseholds} households (${dash.summary.completionPct}%), ${dash.summary.avoidableVisitsSaved} repeat visits saved.\n` +
      `• HH-1042 current state: ${hh1042.demographics.familyMembers} members, ${hh1042.demographics.employedMembers} employed, best visit slot ${hh1042.bestVisitWindow}.\n` +
      `• Open anomalies requiring human review: ${dash.summary.openAnomaliesCount}.`;

    return {
      source: 'local-fallback',
      bankId: this.cloud.bankId,
      query,
      result: { text: localAnswer }
    };
  }
}
