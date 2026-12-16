/**
 * Deterministic seeded PRNG (Mulberry32) so the 100-household synthetic
 * Hyderabad census dataset is reproducible across restarts and tests.
 */
function createRng(seed = 20260410) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const WARDS = [
  { id: 'Ward 01', name: 'Ward 01 — Jubilee & Banjara', targetVerified: 24, totalHouseholds: 25, dominantProfile: 'Mixed Urban Residential' },
  { id: 'Ward 02', name: 'Ward 02 — Madhapur & Hitec', targetVerified: 20, totalHouseholds: 25, dominantProfile: 'IT Professionals & Migrants' },
  { id: 'Ward 03', name: 'Ward 03 — Secunderabad East', targetVerified: 19, totalHouseholds: 25, dominantProfile: 'Dual-Income Commuters' },
  { id: 'Ward 04', name: 'Ward 04 — Charminar & Old City', targetVerified: 22, totalHouseholds: 25, dominantProfile: 'Multi-Generational Households' }
];

const FIRST_NAMES = [
  'Rameshwar', 'Lakshmi', 'Srinivas', 'Padma', 'Venkatesh', 'Anitha', 'Mohammed', 'Farhana',
  'Karthik', 'Deepika', 'Prasad', 'Sunitha', 'Arjun', 'Kavitha', 'Nagaraju', 'Swathi',
  'Imran', 'Ayesha', 'Harish', 'Meena', 'Satish', 'Bhavani', 'Vikram', 'Radhika'
];

const LAST_NAMES = [
  'Rao', 'Reddy', 'Sharma', 'Begum', 'Khan', 'Naidu', 'Goud', 'Varma',
  'Patel', 'Chary', 'Iyer', 'Sheikh', 'Kulkarni', 'Murthy', 'Das', 'Ansari'
];

const LOCALITIES = {
  'Ward 01': ['Road No 12 Banjara Hills', 'Jubilee Enclave', 'Filmnagar Colony', 'Krishna Nagar'],
  'Ward 02': ['Madhapur Lane 4', 'Ayyappa Society', 'Kavuri Hills', 'Kondapur Main Rd'],
  'Ward 03': ['Tarnaka Cross Rd', 'Mettuguda Block B', 'Malkajgiri Street 7', 'Sainikpuri Sector 2'],
  'Ward 04': ['Moghalpura Lane 3', 'Shalibanda Chowk', 'Yakutpura Main', 'Falaknuma Enclave']
};

const AVAILABILITY_WINDOWS = [
  'Weekdays 18:30–20:30',
  'Weekends 09:30–12:30',
  'Weekdays 08:00–09:15',
  'Saturday 16:00–19:00',
  'Sunday 10:00–13:00'
];

const LANGUAGES = ['Telugu', 'Hindi', 'English', 'Urdu'];

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * Builds the 100 synthetic Hyderabad households including Household #1042
 * and seeded multi-cycle visit histories, migration deltas, and anomalies.
 */
export function generateSyntheticDataset() {
  const rng = createRng(20261216);
  const households = [];

  let nextNumericId = 1001;
  for (const ward of WARDS) {
    for (let i = 0; i < ward.totalHouseholds; i++) {
      // Reserve #1042 specifically in Ward 02 as our illustrative Hyderabad household
      let idNum = nextNumericId++;
      if (idNum === 1042) {
        idNum = nextNumericId++;
      }

      const isFeatured1042 = ward.id === 'Ward 02' && i === 0;
      const householdCode = isFeatured1042 ? 'HH-1042' : `HH-${idNum}`;
      const isVerified = isFeatured1042 ? false : i < ward.targetVerified;

      if (isFeatured1042) {
        households.push(createFeaturedHousehold1042());
        continue;
      }

      const familyMembers = 2 + Math.floor(rng() * 5); // 2 to 6
      const seniorCitizens = rng() > 0.55 ? 1 + (rng() > 0.8 ? 1 : 0) : 0;
      const students = Math.min(familyMembers - seniorCitizens, Math.floor(rng() * 3));
      const maxEmployable = Math.max(1, familyMembers - students);
      const employedMembers = Math.min(maxEmployable, 1 + Math.floor(rng() * 3));

      const headName = `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
      const locality = pick(rng, LOCALITIES[ward.id]);
      const houseNo = `${1 + Math.floor(rng() * 88)}-${10 + Math.floor(rng() * 90)}`;
      const preferredLanguage = ward.id === 'Ward 04' && rng() > 0.45 ? 'Hindi' : pick(rng, LANGUAGES.slice(0, 3));
      const bestWindow = pick(rng, AVAILABILITY_WINDOWS);
      const phoneSuffix = String(1000 + Math.floor(rng() * 8999));
      const phone = `+91 98490 ${phoneSuffix}`;

      // Cycle 1 baseline slightly differs from Cycle 2/3 to reflect realistic evolution
      const migratedDelta = rng() > 0.78 ? -1 : rng() > 0.9 ? 1 : 0;
      const cycle1Members = Math.max(1, familyMembers - migratedDelta);
      const cycle1Employed = Math.max(0, employedMembers - (rng() > 0.72 ? 1 : 0));

      const visitOutcomes = [];
      const hadFailedMorningVisit = rng() > 0.52;
      if (hadFailedMorningVisit) {
        visitOutcomes.push({
          cycle: 1,
          date: '2024-11-12',
          slot: 'Weekdays 10:30–12:00',
          outcome: 'Missed',
          reason: 'Door locked — adults at workplace / school',
          enumerator: 'E-104 (K. Sunitha)'
        });
      }
      visitOutcomes.push({
        cycle: 1,
        date: '2024-11-16',
        slot: bestWindow,
        outcome: 'Verified',
        reason: 'Full baseline census completed',
        enumerator: 'E-104 (K. Sunitha)'
      });

      if (rng() > 0.6) {
        visitOutcomes.push({
          cycle: 2,
          date: '2025-10-08',
          slot: bestWindow,
          outcome: 'Verified',
          reason: 'Delta verification via Hindsight recall (3 questions)',
          enumerator: 'E-112 (M. Prakash)'
        });
      }

      if (isVerified) {
        visitOutcomes.push({
          cycle: 3,
          date: '2026-12-04',
          slot: bestWindow,
          outcome: 'Verified',
          reason: 'Rapid confirmation — no new migration since Cycle 2',
          enumerator: 'E-112 (M. Prakash)'
        });
      }

      const history = [
        {
          version: 1,
          cycle: 1,
          timestamp: '2024-11-16T18:40:00+05:30',
          channel: 'Enumerated Door-to-Door',
          summary: 'Initial baseline census recorded',
          snapshot: {
            familyMembers: cycle1Members,
            employedMembers: cycle1Employed,
            students,
            seniorCitizens,
            residenceStatus: 'Permanent'
          }
        }
      ];

      if (migratedDelta !== 0 || cycle1Employed !== employedMembers || isVerified) {
        history.push({
          version: 2,
          cycle: isVerified ? 3 : 2,
          timestamp: isVerified ? '2026-12-04T19:05:00+05:30' : '2025-10-08T19:10:00+05:30',
          channel: rng() > 0.55 ? 'AI Voice Assisted (Telugu/Hindi)' : 'Enumerator Delta Visit',
          summary:
            migratedDelta < 0
              ? '1 member migrated for work/education; household composition updated'
              : cycle1Employed !== employedMembers
              ? 'Employment status updated from recall check'
              : 'Verified unchanged composition via Hindsight delta check',
          snapshot: {
            familyMembers,
            employedMembers,
            students,
            seniorCitizens,
            residenceStatus: migratedDelta < 0 ? 'Active (1 Out-Migrant)' : 'Permanent'
          }
        });
      }

      households.push({
        id: householdCode,
        wardId: ward.id,
        headName,
        address: `H.No ${houseNo}, ${locality}, Hyderabad`,
        phone,
        preferredLanguage,
        smartphoneAccess: rng() > 0.22,
        status: isVerified ? 'Verified' : 'Pending',
        currentCycle: isVerified ? 3 : 2,
        bestVisitWindow: bestWindow,
        failedVisitCount: hadFailedMorningVisit ? 1 : 0,
        avoidableVisitsSaved: isVerified ? (hadFailedMorningVisit ? 2 : 1) : 0,
        questionsAskedLastSurvey: isVerified ? 3 : 14,
        questionsSavedLastSurvey: isVerified ? 11 : 0,
        migrationNote: migratedDelta < 0 ? '1 member relocated to Bengaluru/Pune' : 'Stable residence',
        demographics: {
          familyMembers,
          employedMembers,
          students,
          seniorCitizens,
          residenceStatus: migratedDelta < 0 ? 'Active (1 Out-Migrant)' : 'Permanent'
        },
        visitOutcomes,
        history,
        flags: []
      });
    }
  }

  // Inject realistic duplicate & inconsistency cases for the Verification Queue
  injectSeededAnomalies(households);
  return households;
}

export function createFeaturedHousehold1042() {
  return {
    id: 'HH-1042',
    wardId: 'Ward 02',
    headName: 'Rameshwar Rao K.',
    address: 'H.No 14-62, Madhapur Lane 4, Hyderabad',
    phone: '+91 98490 10420',
    preferredLanguage: 'Telugu',
    smartphoneAccess: true,
    status: 'Pending',
    currentCycle: 2,
    bestVisitWindow: 'Weekdays 18:30–20:30',
    failedVisitCount: 1,
    avoidableVisitsSaved: 1,
    questionsAskedLastSurvey: 3,
    questionsSavedLastSurvey: 11,
    migrationNote: 'Awaiting Cycle 2 delta confirmation',
    demographics: {
      familyMembers: 5,
      employedMembers: 2,
      students: 2,
      seniorCitizens: 1,
      residenceStatus: 'Permanent'
    },
    visitOutcomes: [
      {
        cycle: 1,
        date: '2024-11-10',
        slot: 'Weekdays 11:00–12:30',
        outcome: 'Missed',
        reason: 'Resident unavailable (office hours); neighbour noted evening availability',
        enumerator: 'E-108 (S. Anusha)'
      },
      {
        cycle: 1,
        date: '2024-11-14',
        slot: 'Weekdays 18:30–20:30',
        outcome: 'Verified',
        reason: 'Initial baseline census verified in Telugu',
        enumerator: 'E-108 (S. Anusha)'
      }
    ],
    history: [
      {
        version: 1,
        cycle: 1,
        timestamp: '2024-11-14T19:15:00+05:30',
        channel: 'Enumerator Assisted (Telugu)',
        summary: 'Initial survey completed — 5 members, 2 employed, 2 students, 1 senior citizen',
        snapshot: {
          familyMembers: 5,
          employedMembers: 2,
          students: 2,
          seniorCitizens: 1,
          residenceStatus: 'Permanent'
        }
      }
    ],
    flags: []
  };
}

function injectSeededAnomalies(households) {
  const byIndex = (idx) => households[idx];

  // Pair 1: Potential duplicate registration across Ward 02 & Ward 03 (same phone + similar name)
  const hA = byIndex(28);
  const hB = byIndex(56);
  if (hA && hB) {
    hB.headName = hA.headName;
    hB.phone = hA.phone;
    hB.status = 'Pending';
    hB.flags.push({
      id: `ANOM-${hB.id}-DUP`,
      type: 'Potential Duplicate',
      severity: 'high',
      confidence: 0.94,
      relatedHouseholdId: hA.id,
      description: `Phone ${hB.phone} and head name "${hB.headName}" match existing verified household ${hA.id} (${hA.wardId}). Likely post-relocation re-registration.`,
      status: 'Open'
    });
  }

  // Pair 2: Address collision in Ward 04
  const hC = byIndex(78);
  const hD = byIndex(84);
  if (hC && hD) {
    hD.address = hC.address;
    hD.status = 'Pending';
    hD.flags.push({
      id: `ANOM-${hD.id}-ADDR`,
      type: 'Duplicate Address Collision',
      severity: 'medium',
      confidence: 0.87,
      relatedHouseholdId: hC.id,
      description: `Identical street address "${hD.address}" registered under both ${hC.id} and ${hD.id}. Verify if multi-family portion or duplicate entry.`,
      status: 'Open'
    });
  }

  // Case 3: Demographic consistency anomaly
  const hE = byIndex(42);
  if (hE) {
    hE.demographics.familyMembers = 3;
    hE.demographics.employedMembers = 2;
    hE.demographics.students = 2;
    hE.demographics.seniorCitizens = 1;
    hE.status = 'Pending';
    hE.flags.push({
      id: `ANOM-${hE.id}-SUM`,
      type: 'Demographic Inconsistency',
      severity: 'high',
      confidence: 0.98,
      relatedHouseholdId: null,
      description: `Role counts (2 employed + 2 students + 1 senior = 5) exceed reported total family members (3). Requires enumerator confirmation.`,
      status: 'Open'
    });
  }

  // Case 4: Unresolved conflicting migration report
  const hF = byIndex(63);
  if (hF) {
    hF.status = 'Pending';
    hF.flags.push({
      id: `ANOM-${hF.id}-MIG`,
      type: 'Conflicting Migration Status',
      severity: 'medium',
      confidence: 0.82,
      relatedHouseholdId: null,
      description: `Self-enumeration reported 1 member relocated to Bengaluru, while Cycle 2 field visit logged full household presence.`,
      status: 'Open'
    });
  }
}
