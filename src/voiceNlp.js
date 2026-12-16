/**
 * Multilingual Voice / Text Delta Parser for JANSMRITI.
 * Supports English, Telugu (తెలుగు), and Hindi (हिन्दी) citizen responses
 * and converts conversational statements into structured household delta proposals.
 */

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  another: 1, a: 1, an: 1,
  ఒక: 1, ఒకరు: 1, ఇద్దరు: 2, ముగ్గురు: 3,
  एक: 1, दो: 2, तीन: 3, चार: 4
};

function extractLeadingCount(text, keywords) {
  const lowered = text.toLowerCase();
  for (const kw of keywords) {
    const idx = lowered.indexOf(kw);
    if (idx !== -1) {
      const windowText = lowered.slice(Math.max(0, idx - 26), idx + kw.length + 12);
      const digitMatch = windowText.match(/\b(\d+)\b/);
      if (digitMatch) return Math.min(5, Math.max(1, Number(digitMatch[1])));
      for (const [word, val] of Object.entries(NUMBER_WORDS)) {
        if (windowText.includes(word)) return val;
      }
      return 1;
    }
  }
  return 0;
}

/**
 * Parses a conversational response against a household's prior verified record.
 * Returns proposed demographic deltas, detected destination/city, availability hint,
 * localized agent confirmation response, and confidence score.
 */
export function parseMultilingualSurveyResponse(inputText, currentHousehold, language = 'English') {
  const raw = (inputText || '').trim();
  const text = raw.toLowerCase();
  const base = currentHousehold.demographics;

  const delta = {
    familyMembersDelta: 0,
    employedMembersDelta: 0,
    studentsDelta: 0,
    seniorCitizensDelta: 0,
    migrationDestination: null,
    recommendedWindow: null,
    noChangeConfirmed: false
  };

  const detectedEvents = [];

  // 1. No-change confirmation
  const noChangePatterns = [
    'no change', 'nothing changed', 'everything is same', 'same as before', 'unchanged',
    'మార్పు లేదు', 'అలాగే ఉంది', 'ఏమీ మారలేదు',
    'कोई बदलाव नहीं', 'सब पहले जैसा', 'कुछ नहीं बदला'
  ];
  if (noChangePatterns.some((p) => text.includes(p))) {
    delta.noChangeConfirmed = true;
    detectedEvents.push('Confirmed all prior household records remain unchanged');
  }

  // 2. Out-migration / relocation
  const moveOutPatterns = [
    'moved to', 'relocated', 'shifted to', 'left for', 'went to', 'migrated',
    'వెళ్లారు', 'బెంగళూరు', 'వెళ్లిపోయారు', 'షిఫ్ట్',
    'चला गया', 'चली गई', 'चले गए', 'बेंगलुरु', 'शिफ्ट', 'बाहर गए'
  ];
  if (moveOutPatterns.some((p) => text.includes(p))) {
    const count = extractLeadingCount(raw, ['moved', 'relocated', 'shifted', 'migrated', 'వెళ్లారు', 'వెళ్లిపోయారు', 'चला', 'चली', 'चले', 'शिफ्ट']) || 1;
    delta.familyMembersDelta -= count;

    // Detect city destination
    const cities = [
      ['bengaluru', 'Bengaluru'],
      ['bangalore', 'Bengaluru'],
      ['బెంగళూరు', 'Bengaluru'],
      ['बेंगलुरु', 'Bengaluru'],
      ['pune', 'Pune'],
      ['mumbai', 'Mumbai'],
      ['delhi', 'Delhi'],
      ['chennai', 'Chennai'],
      ['usa', 'Abroad (USA)']
    ];
    for (const [needle, canonical] of cities) {
      if (text.includes(needle)) {
        delta.migrationDestination = canonical;
        break;
      }
    }
    if (!delta.migrationDestination) delta.migrationDestination = 'Other City';

    detectedEvents.push(`Out-migration: -${count} resident member(s) relocated to ${delta.migrationDestination}`);
  }

  // 3. New birth / member joined
  const joinPatterns = ['new baby', 'born', 'married into', 'joined', 'returned home', 'జన్మించారు', 'చేరారు', 'नया सदस्य', 'पैदा', 'वापस आ गए'];
  if (joinPatterns.some((p) => text.includes(p))) {
    const count = extractLeadingCount(raw, ['born', 'joined', 'returned', 'baby', 'జన్మించారు', 'చేరారు', 'पैदा', 'वापस']) || 1;
    delta.familyMembersDelta += count;
    detectedEvents.push(`Household addition: +${count} family member(s)`);
  }

  // 4. Employment gained
  const jobGainedPatterns = [
    'got a job', 'new job', 'started working', 'employed', 'joined work', 'placed in',
    'ఉద్యోగం వచ్చింది', 'పనిలో చేరారు', 'జాబ్ వచ్చింది',
    'नौकरी मिल गई', 'नौकरी लगी', 'काम शुरू किया'
  ];
  if (jobGainedPatterns.some((p) => text.includes(p))) {
    const count = extractLeadingCount(raw, ['job', 'working', 'employed', 'ఉద్యోగం', 'జాబ్', 'नौकरी']) || 1;
    delta.employedMembersDelta += count;
    detectedEvents.push(`Employment update: +${count} employed resident member(s)`);
  }

  // 5. Employment lost / retired
  const retiredPatterns = ['retired', 'lost job', 'stopped working', 'పదవీ విరమణ', 'रिटायर'];
  if (retiredPatterns.some((p) => text.includes(p))) {
    delta.employedMembersDelta -= 1;
    if (text.includes('retired') || text.includes('పదవీ విరమణ') || text.includes('रिटायर')) {
      delta.seniorCitizensDelta += 1;
    }
    detectedEvents.push('Employment transition: -1 employed member');
  }

  // 6. Student update
  const studentPatterns = ['started college', 'started school', 'became a student', 'admission', 'చదువు', 'स्कूल', 'कॉलेज'];
  if (studentPatterns.some((p) => text.includes(p))) {
    delta.studentsDelta += 1;
    detectedEvents.push('Education update: +1 student');
  }

  // 7. Preferred visit timing learned
  if (text.includes('evening') || text.includes('after 6') || text.includes('సాయంత్రం') || text.includes('शाम')) {
    delta.recommendedWindow = 'Weekdays 18:30–20:30';
    detectedEvents.push('Learned availability: Weekdays 18:30–20:30');
  } else if (text.includes('weekend') || text.includes('sunday') || text.includes('ఆదివారం') || text.includes('रविवार')) {
    delta.recommendedWindow = 'Sunday 10:00–13:00';
    detectedEvents.push('Learned availability: Sunday 10:00–13:00');
  }

  const proposedDemographics = {
    familyMembers: Math.max(1, base.familyMembers + delta.familyMembersDelta),
    employedMembers: Math.max(0, base.employedMembers + delta.employedMembersDelta),
    students: Math.max(0, base.students + delta.studentsDelta),
    seniorCitizens: Math.max(0, base.seniorCitizens + delta.seniorCitizensDelta),
    residenceStatus: delta.migrationDestination ? `Active (1 relocated to ${delta.migrationDestination})` : base.residenceStatus
  };

  // Consistency check before human approval
  const roleSum = proposedDemographics.employedMembers + proposedDemographics.students + proposedDemographics.seniorCitizens;
  const consistencyWarning =
    roleSum > proposedDemographics.familyMembers + 1
      ? `Note: Combined roles (${roleSum}) exceed updated household size (${proposedDemographics.familyMembers}). Flagged for enumerator check.`
      : null;

  const localizedReply = buildLocalizedReply(language, currentHousehold, proposedDemographics, detectedEvents, delta);

  return {
    language,
    rawText: raw,
    detectedEvents,
    delta,
    previousDemographics: { ...base },
    proposedDemographics,
    consistencyWarning,
    confidence: detectedEvents.length > 0 ? 0.94 : 0.65,
    agentReply: localizedReply
  };
}

function buildLocalizedReply(language, household, proposed, events, delta) {
  if (events.length === 0) {
    if (language === 'Telugu') {
      return `ధన్యవాదాలు. ${household.id} కోసం ఏవైనా సభ్యుల మార్పులు లేదా ఉద్యోగ మార్పులు ఉంటే దయచేసి స్పష్టంగా చెప్పండి.`;
    }
    if (language === 'Hindi') {
      return `धन्यवाद। कृपया बताएं कि ${household.id} में किसी सदस्य के स्थान परिवर्तन या रोजगार में कोई बदलाव हुआ है या नहीं।`;
    }
    return `Thank you. Could you clarify if any member of ${household.id} moved, changed employment, or if everything remains the same as the last survey?`;
  }

  if (delta.noChangeConfirmed) {
    if (language === 'Telugu') {
      return `సరే, ${household.id} వివరాలు యథాతథంగా ఉన్నాయి (${proposed.familyMembers} కుటుంబ సభ్యులు, ${proposed.employedMembers} ఉద్యోగులు). ఈ ధృవీకరణను భద్రపరచాలా?`;
    }
    if (language === 'Hindi') {
      return `ठीक है, ${household.id} के सभी विवरण पहले जैसे ही हैं (${proposed.familyMembers} सदस्य, ${proposed.employedMembers} कार्यरत)। क्या मैं इस सत्यापन को सहेज लूँ?`;
    }
    return `Confirmed — no changes for ${household.id} (${proposed.familyMembers} members, ${proposed.employedMembers} employed). Ready to commit Cycle verification to Hindsight memory.`;
  }

  if (language === 'Telugu') {
    return `గమనించాను: ${household.id} లో కుటుంబ సభ్యులు ${household.demographics.familyMembers} నుండి ${proposed.familyMembers} కు, ఉద్యోగులు ${household.demographics.employedMembers} నుండి ${proposed.employedMembers} కు మారారు. ధృవీకరించి సేవ్ చేయాలా?`;
  }
  if (language === 'Hindi') {
    return `समझ गया: ${household.id} में कुल सदस्य ${household.demographics.familyMembers} से ${proposed.familyMembers} और कार्यरत सदस्य ${household.demographics.employedMembers} से ${proposed.employedMembers} अपडेट किए गए हैं। क्या इसे सत्यापित करके सेव करें?`;
  }
  return `Captured delta for ${household.id}: Family members ${household.demographics.familyMembers} → ${proposed.familyMembers}, Employed residents ${household.demographics.employedMembers} → ${proposed.employedMembers}${delta.migrationDestination ? `, Migration noted: ${delta.migrationDestination}` : ''}. Ready for verification and Hindsight retention.`;
}
