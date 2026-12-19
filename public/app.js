import { initMemoryCanvas } from './memoryCanvas.js?v=6';

const state = {
  activeTab: 'overview',
  households: [],
  dashboard: null,
  selectedCitizenId: 'HH-1042',
  selectedEnumId: 'HH-1042',
  pendingProposal: null,
  offlineMode: false,
  offlineQueue: [],
  govScale: 'live',
  memoryFilter: 'All',
  cloudStatus: null
};

// ---------------- API Helpers ----------------
async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showToast(message) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// ---------------- Animation Helpers ----------------
function animateNumber(el, targetVal, { duration = 520, format = (v) => Math.round(v).toLocaleString() } = {}) {
  if (!el) return;
  const end = Number(targetVal);
  if (!Number.isFinite(end)) {
    el.textContent = targetVal;
    return;
  }
  const start = Number(el.dataset.numValue ?? 0);
  el.dataset.numValue = String(end);
  if (start === end) {
    el.textContent = format(end);
    return;
  }
  const t0 = performance.now();
  function tick(now) {
    const progress = Math.min(1, (now - t0) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = format(start + (end - start) * eased);
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function pulseClass(el, className) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

function setWaveformActive(active) {
  const wf = document.getElementById('voiceWaveform');
  if (wf) wf.classList.toggle('active', active);
}

function setupScrollReveal() {
  const targets = document.querySelectorAll('.section-block');
  targets.forEach((el) => el.classList.add('reveal-section'));
  if (!('IntersectionObserver' in window)) {
    targets.forEach((el) => el.classList.add('is-visible'));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
        }
      });
    },
    { threshold: 0.08 }
  );
  targets.forEach((el) => observer.observe(el));
}

// ---------------- Data Loading ----------------
async function refreshAll() {
  const [hhRes, dashRes, cloudRes] = await Promise.all([
    api('/api/households'),
    api('/api/dashboard'),
    api('/api/hindsight/config')
  ]);
  state.households = hhRes.households;
  state.dashboard = dashRes;
  state.cloudStatus = cloudRes;

  renderTopStatus();
  renderCloudStatus();
  renderOverview();
  renderCitizenPortal();
  renderEnumeratorRegistry();
  await loadEnumeratorDetail(state.selectedEnumId);
  renderVisitPlanner();
  renderAnomalyQueue();
  renderGovernmentPortal();
}

function renderCloudStatus() {
  const cs = state.cloudStatus;
  if (!cs) return;
  const btn = document.getElementById('hindsightCloudBtn');
  const btnText = document.getElementById('cloudBtnText');
  const consoleLabel = document.getElementById('cloudConsoleBankLabel');
  const disconnectBtn = document.getElementById('disconnectCloudBtn');
  const modalStatus = document.getElementById('cloudModalStatus');

  if (cs.connected) {
    btn.classList.remove('btn-secondary');
    btn.classList.add('btn-cloud-connected');
    btnText.textContent = `Cloud: ${cs.bankId} (${cs.cloudCallCount} calls)`;
    consoleLabel.textContent = `Connected: ${cs.bankId} • ${cs.maskedKey}`;
    disconnectBtn.classList.remove('hidden');
    modalStatus.textContent = `Connected to ${cs.baseUrl} (Bank: ${cs.bankId}, Key: ${cs.maskedKey})`;
  } else {
    btn.classList.add('btn-secondary');
    btn.classList.remove('btn-cloud-connected');
    btnText.textContent = 'Connect Hindsight Cloud';
    consoleLabel.textContent = 'Local Mode — Connect Cloud Key';
    disconnectBtn.classList.add('hidden');
    modalStatus.textContent = 'Not connected yet. Using local Hindsight engine until an API key is provided.';
  }

  document.getElementById('cloudBaseUrlInput').value = cs.baseUrl || 'https://api.hindsight.vectorize.io';
  document.getElementById('cloudBankIdInput').value = cs.bankId || 'jansmriti-hyderabad';
}

function renderTopStatus() {
  const s = state.dashboard.summary;
  document.getElementById('liveChipText').textContent =
    `${s.registeredHouseholds} HH • ${s.completionPct}% Verified`;
  document.getElementById('anomalyQueueBadge').textContent = s.openAnomaliesCount;
}

// ---------------- Navigation ----------------
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
  if (tabName === 'government' && state.dashboard) {
    renderGovernmentPortal();
  }
  requestAnimationFrame(() => {
    document.querySelectorAll(`#tab-${tabName} .reveal-section`).forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95) el.classList.add('is-visible');
    });
  });
}

function switchSubtab(subName) {
  document.querySelectorAll('.subtab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.subtab === subName);
  });
  document.querySelectorAll('.subtab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `subtab-${subName}`);
  });
}

// ---------------- 1. Overview Tab ----------------
function renderOverview() {
  const lcEl = document.getElementById('overviewLearningCurve');
  lcEl.innerHTML = state.dashboard.learningCurve
    .map(
      (item) => `
      <div class="lc-card">
        <div class="lc-stage">${escapeHtml(item.stage)}</div>
        <div class="lc-title">${escapeHtml(item.title)}</div>
        <p class="lc-desc">${escapeHtml(item.behaviour)}</p>
        <span class="lc-pill">${item.questions} Questions Avg</span>
      </div>`
    )
    .join('');

  const hh1042 = state.households.find((h) => h.id === 'HH-1042');
  if (!hh1042) return;

  const badge = document.getElementById('hero1042Badge');
  badge.textContent = hh1042.status === 'Verified' ? `Verified (Cycle ${hh1042.currentCycle})` : 'Cycle 2 Pending';
  badge.className = `status-badge ${hh1042.status === 'Verified' ? 'verified' : ''}`;

  const d = hh1042.demographics;
  const currMembersEl = document.getElementById('heroCurrMembers');
  const currEmpEl = document.getElementById('heroCurrEmployed');
  currMembersEl.textContent = d.familyMembers;
  currMembersEl.className = d.familyMembers < 5 ? 'delta-down' : '';
  currEmpEl.textContent = d.employedMembers;
  currEmpEl.className = d.employedMembers > 2 ? 'delta-up' : '';
  document.getElementById('heroCurrStudents').textContent = d.students;
  document.getElementById('heroCurrSeniors').textContent = d.seniorCitizens;
}

// ---------------- 2. Citizen Portal ----------------
function renderCitizenPortal() {
  const select = document.getElementById('citizenHouseholdSelect');
  const prevVal = state.selectedCitizenId;
  // Put HH-1042 first for effortless demo access
  const sorted = [...state.households].sort((a, b) => (a.id === 'HH-1042' ? -1 : b.id === 'HH-1042' ? 1 : a.id.localeCompare(b.id)));
  select.innerHTML = sorted
    .map((h) => `<option value="${escapeHtml(h.id)}">${escapeHtml(h.id)} — ${escapeHtml(h.headName)} (${escapeHtml(h.wardId)})</option>`)
    .join('');
  select.value = state.households.some((h) => h.id === prevVal) ? prevVal : 'HH-1042';
  state.selectedCitizenId = select.value;

  const hh = state.households.find((h) => h.id === state.selectedCitizenId);
  if (!hh) return;

  document.getElementById('citHhId').textContent = hh.id;
  document.getElementById('citHhHead').textContent = hh.headName;
  document.getElementById('citHhAddr').textContent = `${hh.address} • ${hh.wardId}`;
  const statusEl = document.getElementById('citHhStatus');
  statusEl.textContent = hh.status;
  statusEl.className = `status-badge ${hh.status === 'Verified' ? 'verified' : ''}`;

  document.getElementById('citRecallMeta').textContent =
    `Version v${hh.history.length} • ${hh.questionsSavedLastSurvey || 11} baseline fields recalled`;
  document.getElementById('citValMembers').textContent = hh.demographics.familyMembers;
  document.getElementById('citValEmployed').textContent = hh.demographics.employedMembers;
  document.getElementById('citValStudents').textContent = hh.demographics.students;
  document.getElementById('citValSeniors').textContent = hh.demographics.seniorCitizens;
  document.getElementById('citBestWindow').textContent = hh.bestVisitWindow;

  document.getElementById('citHistoryList').innerHTML = [...hh.history]
    .reverse()
    .map(
      (ver) => `
      <div class="tl-item">
        <div class="tl-meta">v${ver.version} • Cycle ${ver.cycle} • ${escapeHtml(ver.channel)}</div>
        <div>${escapeHtml(ver.summary)}</div>
      </div>`
    )
    .join('');

  // Seed initial Hindsight prompt if chat feed is empty or household changed
  resetCitizenChatIntro(hh);
}

function resetCitizenChatIntro(hh) {
  const feed = document.getElementById('citizenChatFeed');
  const lang = document.getElementById('citizenLanguageSelect').value;
  let promptText = `Hello ${hh.headName}. Hindsight recalled your previous record (${hh.demographics.familyMembers} members, ${hh.demographics.employedMembers} employed, ${hh.demographics.students} students, ${hh.demographics.seniorCitizens} senior). Has there been any change in household members, employment status, or residence?`;

  if (lang === 'Telugu') {
    promptText = `నమస్కారం ${hh.headName} గారు. గత సర్వే ప్రకారం మీ ఇంట్లో ${hh.demographics.familyMembers} మంది సభ్యులు, ${hh.demographics.employedMembers} ఉద్యోగులు ఉన్నారు. కుటుంబ సభ్యుల సంఖ్య, ఉద్యోగం లేదా నివాసంలో ఏవైనా మార్పులు ఉన్నాయా?`;
  } else if (lang === 'Hindi') {
    promptText = `नमस्ते ${hh.headName} जी। पिछले सर्वेक्षण के अनुसार आपके परिवार में ${hh.demographics.familyMembers} सदस्य और ${hh.demographics.employedMembers} कार्यरत सदस्य थे। क्या सदस्य संख्या, रोजगार या निवास स्थान में कोई बदलाव हुआ है?`;
  }

  feed.innerHTML = '';
  appendChatMessage('agent', 'JANSMRITI AI Assistant', promptText);
}

function appendChatMessage(role, author, text) {
  const feed = document.getElementById('citizenChatFeed');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.innerHTML = `<div class="chat-author">${escapeHtml(author)}</div><div>${escapeHtml(text)}</div>`;
  feed.appendChild(div);
  feed.scrollTop = feed.scrollHeight;
}

function speakIfEnabled(text, language) {
  const toggle = document.getElementById('ttsToggle');
  if (!toggle.checked || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = language === 'Telugu' ? 'te-IN' : language === 'Hindi' ? 'hi-IN' : 'en-IN';
  window.speechSynthesis.speak(utter);
}

async function analyzeCitizenResponse(rawText) {
  const text = rawText.trim();
  if (!text) return;

  const hhId = state.selectedCitizenId;
  const language = document.getElementById('citizenLanguageSelect').value;
  appendChatMessage('user', `Citizen (${language})`, text);
  setWaveformActive(true);

  try {
    const parsed = await api('/api/voice-parse', {
      method: 'POST',
      body: JSON.stringify({ householdId: hhId, text, language })
    });
    appendChatMessage('agent', 'JANSMRITI AI Assistant', parsed.agentReply);
    speakIfEnabled(parsed.agentReply, language);
    state.pendingProposal = { householdId: hhId, parsed };
    renderCitizenDiffProposal(parsed);
  } catch (err) {
    showToast(`Error analyzing response: ${err.message}`);
  } finally {
    setTimeout(() => setWaveformActive(false), 1200);
  }
}

function renderCitizenDiffProposal(parsed) {
  const card = document.getElementById('citizenDiffCard');
  card.classList.remove('hidden');

  document.getElementById('diffConfidence').textContent = `${Math.round(parsed.confidence * 100)}% Confidence`;
  const eventsEl = document.getElementById('diffEventsList');
  eventsEl.innerHTML = (parsed.detectedEvents.length ? parsed.detectedEvents : ['Manual review suggested'])
    .map((ev) => `<span class="diff-event-tag">• ${escapeHtml(ev)}</span>`)
    .join('');

  const prev = parsed.previousDemographics;
  const next = parsed.proposedDemographics;
  document.getElementById('diffMetricsRow').innerHTML = `
    <div class="diff-metric-box"><span>Family Members</span><strong>${prev.familyMembers} → ${next.familyMembers}</strong></div>
    <div class="diff-metric-box"><span>Employed</span><strong>${prev.employedMembers} → ${next.employedMembers}</strong></div>
    <div class="diff-metric-box"><span>Students</span><strong>${prev.students} → ${next.students}</strong></div>
    <div class="diff-metric-box"><span>Senior Citizens</span><strong>${prev.seniorCitizens} → ${next.seniorCitizens}</strong></div>
  `;

  const warnEl = document.getElementById('diffWarningBanner');
  if (parsed.consistencyWarning) {
    warnEl.textContent = parsed.consistencyWarning;
    warnEl.classList.remove('hidden');
  } else {
    warnEl.classList.add('hidden');
  }
}

function setupSpeechRecognition() {
  const micBtn = document.getElementById('micBtn');
  const micLabel = document.getElementById('micLabel');
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRec) {
    micBtn.addEventListener('click', () => {
      showToast('Browser SpeechRecognition unavailable here — use sample chips or type your response.');
    });
    return;
  }

  let recognition = null;
  let listening = false;

  micBtn.addEventListener('click', () => {
    if (listening && recognition) {
      recognition.stop();
      return;
    }
    recognition = new SpeechRec();
    const lang = document.getElementById('citizenLanguageSelect').value;
    recognition.lang = lang === 'Telugu' ? 'te-IN' : lang === 'Hindi' ? 'hi-IN' : 'en-IN';
    recognition.interimResults = false;

    listening = true;
    micBtn.classList.add('listening');
    micLabel.textContent = 'Listening...';
    setWaveformActive(true);

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      document.getElementById('citizenTextInput').value = transcript;
      analyzeCitizenResponse(transcript);
    };
    recognition.onerror = () => {
      showToast('Microphone capture cancelled or unavailable — try typing or tapping a sample chip.');
    };
    recognition.onend = () => {
      listening = false;
      micBtn.classList.remove('listening');
      micLabel.textContent = 'Speak';
      setWaveformActive(false);
    };
    recognition.start();
  });
}

// ---------------- 3. Enumerator Portal ----------------
function getFilteredHouseholds() {
  const search = document.getElementById('enumSearchInput').value.trim().toLowerCase();
  const ward = document.getElementById('enumWardFilter').value;
  const status = document.getElementById('enumStatusFilter').value;

  return state.households.filter((h) => {
    if (ward !== 'All' && h.wardId !== ward) return false;
    if (status !== 'All' && h.status !== status) return false;
    if (search) {
      const hay = `${h.id} ${h.headName} ${h.address} ${h.wardId}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function renderEnumeratorRegistry() {
  const filtered = getFilteredHouseholds();
  document.getElementById('enumCountLabel').textContent = `Showing ${filtered.length} of ${state.households.length} synthetic households`;

  const listEl = document.getElementById('enumHouseholdList');
  listEl.innerHTML = filtered
    .map((h) => {
      const hasOpenFlag = h.flags.some((f) => f.status === 'Open');
      const badgeClass = hasOpenFlag ? 'flagged' : h.status === 'Verified' ? 'verified' : '';
      const badgeLabel = hasOpenFlag ? 'Flagged' : h.status;
      return `
        <button class="hh-row ${h.id === state.selectedEnumId ? 'selected' : ''}" data-hhid="${escapeHtml(h.id)}">
          <div class="hh-row-top">
            <span class="mono-tag">${escapeHtml(h.id)}</span>
            <span class="status-badge ${badgeClass}">${escapeHtml(badgeLabel)}</span>
          </div>
          <div class="hh-row-name">${escapeHtml(h.headName)}</div>
          <div class="hh-row-sub">${escapeHtml(h.wardId)} • ${h.demographics.familyMembers} members • ${escapeHtml(h.bestVisitWindow)}</div>
        </button>`;
    })
    .join('');

  listEl.querySelectorAll('.hh-row').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedEnumId = btn.dataset.hhid;
      renderEnumeratorRegistry();
      loadEnumeratorDetail(state.selectedEnumId);
    });
  });
}

async function loadEnumeratorDetail(hhId) {
  const pane = document.getElementById('enumDetailPane');
  try {
    const data = await api(`/api/households/${hhId}`);
    const hh = data.household;
    const adapt = data.adaptation;

    pane.innerHTML = `
      <div class="card-header-row">
        <div>
          <span class="mono-tag">${escapeHtml(hh.id)} • ${escapeHtml(hh.wardId)}</span>
          <h3 class="card-title-sm" style="margin-top:6px;">${escapeHtml(hh.headName)}</h3>
          <p class="muted-sm">${escapeHtml(hh.address)} • ${escapeHtml(hh.phone)} • ${hh.smartphoneAccess ? 'Smartphone Access' : 'No Smartphone (Assisted Visit)'}</p>
        </div>
        <span class="status-badge ${hh.status === 'Verified' ? 'verified' : ''}">${escapeHtml(hh.status)}</span>
      </div>

      <div class="recall-banner">
        <strong>Hindsight Adaptation Strategy</strong>
        <span>${escapeHtml(adapt.channelStrategy)}</span>
        <span>Optimal Visit Slot: <strong>${escapeHtml(adapt.recommendedVisitWindow)}</strong> (${adapt.pastMissedVisits} past missed visit(s) learned)</span>
      </div>

      <div class="skipped-box">
        <strong>${adapt.skippedFieldsCount} Unchanged Baseline Fields Remembered &amp; Skipped</strong>
        <div class="skipped-tags">
          ${adapt.skippedFields.map((f) => `<span class="skipped-tag">✓ ${escapeHtml(f)}</span>`).join('')}
        </div>
      </div>

      <div class="sub-label">Targeted Delta Questions (${adapt.targetedQuestions.length} Only)</div>
      <div class="delta-questions-box">
        ${adapt.targetedQuestions
          .map(
            (q) => `
          <div class="dq-item">
            <div><strong>${escapeHtml(q.id)}:</strong> ${escapeHtml(q.prompt)}</div>
            <div class="dq-reason">Why Hindsight asks: ${escapeHtml(q.reason)}</div>
          </div>`
          )
          .join('')}
      </div>

      <form id="enumVerifyForm">
        <div class="enum-edit-grid">
          <label>Family Members
            <input type="number" name="familyMembers" min="1" value="${hh.demographics.familyMembers}" />
          </label>
          <label>Employed
            <input type="number" name="employedMembers" min="0" value="${hh.demographics.employedMembers}" />
          </label>
          <label>Students
            <input type="number" name="students" min="0" value="${hh.demographics.students}" />
          </label>
          <label>Senior Citizens
            <input type="number" name="seniorCitizens" min="0" value="${hh.demographics.seniorCitizens}" />
          </label>
        </div>

        <div class="diff-actions" style="flex-wrap:wrap;">
          <button type="submit" class="btn btn-emerald">
            ${state.offlineMode ? 'Queue Update Offline' : '✓ Verify & Retain Delta'}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="logMissedVisitBtn">
            Log Missed Morning Visit (Test Feedback)
          </button>
        </div>
      </form>
    `;

    document.getElementById('enumVerifyForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const demographics = {
        familyMembers: Number(fd.get('familyMembers')),
        employedMembers: Number(fd.get('employedMembers')),
        students: Number(fd.get('students')),
        seniorCitizens: Number(fd.get('seniorCitizens')),
        residenceStatus: hh.demographics.residenceStatus
      };

      if (state.offlineMode) {
        state.offlineQueue.push({
          householdId: hh.id,
          demographics,
          summary: `Offline delta queued by enumerator (${demographics.familyMembers} members, ${demographics.employedMembers} employed)`
        });
        updateOfflineUI();
        showToast(`Queued ${hh.id} offline. Click "Sync Offline Queue" when online.`);
        return;
      }

      await api(`/api/households/${hh.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          demographics,
          channel: 'Enumerator Delta Form',
          summary: `Enumerator verified delta (${demographics.familyMembers} members, ${demographics.employedMembers} employed)`
        })
      });
      showToast(`Verified ${hh.id} and retained in Hindsight memory.`);
      await refreshAll();
    });

    document.getElementById('logMissedVisitBtn').addEventListener('click', async () => {
      const res = await api(`/api/households/${hh.id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          visitOutcome: 'Missed',
          visitSlot: 'Weekdays 10:30–12:00',
          note: 'Door locked at 10:30 AM — shifted recommendation to evening availability'
        })
      });
      showToast(res.message);
      await refreshAll();
    });
  } catch (err) {
    pane.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

function renderVisitPlanner() {
  const pending = state.households.filter((h) => h.status === 'Pending');
  const tbody = document.getElementById('visitPlannerBody');
  tbody.innerHTML = pending
    .slice(0, 20)
    .map(
      (h) => `
      <tr>
        <td><strong>${escapeHtml(h.id)}</strong> — ${escapeHtml(h.headName)}</td>
        <td>${escapeHtml(h.wardId)}</td>
        <td>${h.failedVisitCount} missed</td>
        <td><span class="chip-info">${escapeHtml(h.bestVisitWindow)}</span></td>
        <td>${h.smartphoneAccess ? `Voice Self-Check (${escapeHtml(h.preferredLanguage)})` : 'Assisted Field Visit'}</td>
        <td>
          <button class="btn btn-ghost btn-sm open-in-enum" data-hhid="${escapeHtml(h.id)}">Open Form</button>
        </td>
      </tr>`
    )
    .join('');

  tbody.querySelectorAll('.open-in-enum').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedEnumId = btn.dataset.hhid;
      switchSubtab('registry');
      renderEnumeratorRegistry();
      loadEnumeratorDetail(state.selectedEnumId);
    });
  });
}

function renderAnomalyQueue() {
  const container = document.getElementById('anomalyListContainer');
  const anomalies = state.dashboard.openAnomalies;

  if (!anomalies.length) {
    container.innerHTML = `<div class="recall-banner"><strong>All Clear</strong><span>No open duplicate or demographic inconsistency flags awaiting verification.</span></div>`;
    return;
  }

  container.innerHTML = anomalies
    .map(
      (a) => `
      <div class="anomaly-card">
        <div style="flex:1; min-width:260px;">
          <div style="display:flex; gap:8px; align-items:center; margin-bottom:6px;">
            <span class="mono-tag">${escapeHtml(a.householdId)}</span>
            <span class="status-badge flagged">${escapeHtml(a.type)}</span>
            <span class="muted-sm">${Math.round(a.confidence * 100)}% AI Confidence</span>
          </div>
          <div><strong>${escapeHtml(a.headName)}</strong> (${escapeHtml(a.wardId)})</div>
          <p class="muted-sm" style="margin-top:4px;">${escapeHtml(a.description)}</p>
        </div>
        <div class="diff-actions">
          <button class="btn btn-emerald btn-sm resolve-flag-btn" data-hhid="${escapeHtml(a.householdId)}" data-flagid="${escapeHtml(a.id)}" data-action="merge">
            ✓ Resolve / Merge
          </button>
          <button class="btn btn-ghost btn-sm resolve-flag-btn" data-hhid="${escapeHtml(a.householdId)}" data-flagid="${escapeHtml(a.id)}" data-action="dismiss">
            Dismiss as Unique
          </button>
        </div>
      </div>`
    )
    .join('');

  container.querySelectorAll('.resolve-flag-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await api(`/api/households/${btn.dataset.hhid}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          flagId: btn.dataset.flagid,
          action: btn.dataset.action
        })
      });
      showToast(res.message);
      await refreshAll();
    });
  });
}

function updateOfflineUI() {
  document.getElementById('offlineQueueCount').textContent = state.offlineQueue.length;
  document.getElementById('syncOfflineBtn').disabled = state.offlineQueue.length === 0;
  document.getElementById('offlineModeToggleWrap').classList.toggle('offline-active', state.offlineMode);
}

// ---------------- 4. Government & Memory AI Portal ----------------
function renderGovernmentPortal() {
  const dash = state.dashboard;
  const isCity = state.govScale === 'city';
  const metrics = isCity ? dash.cityScaleDemoBenchmark : dash.summary;

  document.getElementById('govKpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Population</div>
      <div class="kpi-val" id="kpiValPop">0</div>
      <div class="kpi-sub">${isCity ? 'City-scale demo projection' : 'Live 100-HH simulation'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Registered Households</div>
      <div class="kpi-val" id="kpiValReg">0</div>
      <div class="kpi-sub">Unique HH identifiers</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Verified Households</div>
      <div class="kpi-val" id="kpiValVer" style="color:var(--emerald);">0</div>
      <div class="kpi-sub">${metrics.completionPct}% survey completion</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending Households</div>
      <div class="kpi-val" id="kpiValPen" style="color:var(--saffron);">0</div>
      <div class="kpi-sub">Scheduled via Hindsight slots</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Avoidable Repeat Visits</div>
      <div class="kpi-val" id="kpiValSav" style="color:var(--indigo);">0</div>
      <div class="kpi-sub">${isCity ? metrics.potentialDuplicates + ' potential duplicates' : metrics.openAnomaliesCount + ' open flags in queue'}</div>
    </div>
  `;

  animateNumber(document.getElementById('kpiValPop'), metrics.totalPopulation);
  animateNumber(document.getElementById('kpiValReg'), metrics.registeredHouseholds);
  animateNumber(document.getElementById('kpiValVer'), metrics.verifiedHouseholds);
  animateNumber(document.getElementById('kpiValPen'), metrics.pendingHouseholds);
  animateNumber(document.getElementById('kpiValSav'), isCity ? metrics.avoidableRepeatVisits : metrics.avoidableVisitsSaved);

  // Ward Progress Bars
  const wards = isCity ? dash.cityScaleDemoBenchmark.wardProgress : dash.wardProgress;
  document.getElementById('wardProgressSubtitle').textContent = isCity
    ? 'Illustrative municipal ward cluster benchmark'
    : 'Live ward completion across 100 synthetic Hyderabad households';

  document.getElementById('wardProgressBars').innerHTML = wards
    .map(
      (w) => `
      <div class="ward-bar-item">
        <div class="ward-bar-top">
          <span>${escapeHtml(w.name || w.id)}</span>
          <span>${w.completionPct}%${w.verified !== undefined ? ` (${w.verified}/${w.total})` : ''}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${w.completionPct}%"></div>
        </div>
      </div>`
    )
    .join('');

  // AI Memory Insights & Demographics
  const s = dash.summary;
  document.getElementById('aiInsightsPanel').innerHTML = `
    <div class="insight-cards-stack">
      <div class="insight-tile">
        <strong>${isCity ? '128 repeat visits potentially avoidable' : `${s.avoidableVisitsSaved} repeat visits saved across 100 HH`}</strong>
        <span>Based on previously verified household records &amp; learned evening/weekend availability</span>
      </div>
      <div class="insight-tile">
        <strong>${isCity ? '23 potential duplicate records' : `${s.openAnomaliesCount} flagged anomalies awaiting review`}</strong>
        <span>Cross-ward phone matches, address collisions &amp; demographic role mismatches</span>
      </div>
      <div class="insight-tile">
        <strong>Demographics (Live 100 HH): ${s.totalEmployed} Employed • ${s.totalStudents} Students • ${s.totalSeniors} Seniors</strong>
        <span>${s.outMigrants} households with tracked out-migration (Bengaluru / Pune corridors)</span>
      </div>
    </div>
  `;

  renderCycleBenchmarkCharts(dash.cycleBenchmark);
  renderMemoryStream();
}

function renderCycleBenchmarkCharts(cycles) {
  const specs = [
    { keyH: 'hindsightAvgQuestions', keyB: 'baselineAvgQuestions', title: 'Avg Questions Asked per Household', unit: ' Qs', max: 16 },
    { keyH: 'hindsightFailedVisits', keyB: 'baselineFailedVisits', title: 'Unsuccessful Door Visits (per 100 HH)', unit: '', max: 50 },
    { keyH: 'hindsightAvgMinutes', keyB: 'baselineAvgMinutes', title: 'Avg Survey Duration', unit: ' min', max: 20 },
    { keyH: 'hindsightDuplicateRatePct', keyB: 'baselineDuplicateRatePct', title: 'Duplicate Record Rate', unit: '%', max: 10 }
  ];

  const container = document.getElementById('cycleBenchmarkCharts');
  container.innerHTML = specs
    .map((spec) => {
      const svgW = 460;
      const svgH = 170;
      const barBaseY = 136;
      const chartH = 104;

      const groups = cycles
        .map((c, idx) => {
          const x0 = 42 + idx * 145;
          const vH = Number(c[spec.keyH]);
          const vB = Number(c[spec.keyB]);
          const hH = Math.max(4, Math.round((vH / spec.max) * chartH));
          const hB = Math.max(4, Math.round((vB / spec.max) * chartH));
          const delayH = (idx * 0.1).toFixed(2);
          const delayB = (idx * 0.1 + 0.06).toFixed(2);
          return `
            <rect class="svg-bar-anim" style="animation-delay:${delayH}s" x="${x0}" y="${barBaseY - hH}" width="36" height="${hH}" rx="5" fill="#6366F1">
              <title>${escapeHtml(c.cycle)} • JANSMRITI + Hindsight: ${vH}${spec.unit}</title>
            </rect>
            <text x="${x0 + 18}" y="${barBaseY - hH - 6}" text-anchor="middle" font-size="11" font-weight="700" fill="#22D3EE">${vH}${spec.unit}</text>
            <rect class="svg-bar-anim" style="animation-delay:${delayB}s" x="${x0 + 44}" y="${barBaseY - hB}" width="36" height="${hB}" rx="5" fill="#475569">
              <title>${escapeHtml(c.cycle)} • Memory-Disabled Baseline: ${vB}${spec.unit}</title>
            </rect>
            <text x="${x0 + 62}" y="${barBaseY - hB - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="#CBD5E1">${vB}${spec.unit}</text>
            <text x="${x0 + 40}" y="156" text-anchor="middle" font-size="11" fill="#94A3B8">${escapeHtml(c.cycle.split(' ')[0] + ' ' + c.cycle.split(' ')[1])}</text>
          `;
        })
        .join('');

      return `
        <div class="bench-card">
          <div class="bench-title">${escapeHtml(spec.title)}</div>
          <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="auto" role="img" aria-label="${escapeHtml(spec.title)}">
            <line x1="20" y1="${barBaseY}" x2="${svgW - 15}" y2="${barBaseY}" stroke="rgba(148, 163, 184, 0.28)" stroke-width="1" />
            ${groups}
          </svg>
        </div>`;
    })
    .join('');
}

function renderMemoryStream() {
  const stream = document.getElementById('memoryLogStream');
  const items = state.dashboard.memoryLog.filter(
    (m) => state.memoryFilter === 'All' || m.operation === state.memoryFilter
  );

  stream.innerHTML = items
    .map(
      (m) => `
      <div class="mem-row">
        <span class="mem-op-badge ${escapeHtml(m.operation)}">${escapeHtml(m.operation)}</span>
        <span class="mono-tag">${escapeHtml(m.householdId)}</span>
        <div>${escapeHtml(m.summary)}</div>
      </div>`
    )
    .join('');
}

// ---------------- Event Wiring ----------------
function bindEvents() {
  document.querySelectorAll('.nav-pill').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.goto));
  });

  document.querySelectorAll('.subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchSubtab(btn.dataset.subtab));
  });

  // Reset #1042 Demo
  document.getElementById('resetDemoBtn').addEventListener('click', async () => {
    await api('/api/demo/reset-1042', { method: 'POST' });
    state.pendingProposal = null;
    document.getElementById('citizenDiffCard').classList.add('hidden');
    showToast('Household #1042 reset to Cycle 1 baseline (5 members, 2 employed).');
    await refreshAll();
  });

  // Quick Simulate #1042 on Overview Card
  document.getElementById('quickSimulate1042Btn').addEventListener('click', async () => {
    const parsed = await api('/api/voice-parse', {
      method: 'POST',
      body: JSON.stringify({
        householdId: 'HH-1042',
        text: 'One family member moved to Bengaluru, and another got a job.',
        language: 'English'
      })
    });
    await api('/api/households/HH-1042/verify', {
      method: 'POST',
      body: JSON.stringify({
        demographics: parsed.proposedDemographics,
        channel: 'Overview Live Demo (AI Voice)',
        migrationNote: '1 member relocated to Bengaluru',
        summary: 'Verified #1042 delta: 5→4 members (Bengaluru migration), 2→3 employed'
      })
    });
    showToast('HH-1042 updated live: 5→4 family members, 2→3 employed residents!');
    await refreshAll();
    pulseClass(document.getElementById('hero1042Card'), 'flash-update');
    pulseClass(document.getElementById('heroCurrMembers'), 'delta-pop');
    pulseClass(document.getElementById('heroCurrEmployed'), 'delta-pop');
  });

  // Citizen Portal Controls
  document.getElementById('citizenHouseholdSelect').addEventListener('change', (e) => {
    state.selectedCitizenId = e.target.value;
    state.pendingProposal = null;
    document.getElementById('citizenDiffCard').classList.add('hidden');
    renderCitizenPortal();
  });

  document.getElementById('citizenLanguageSelect').addEventListener('change', () => {
    const hh = state.households.find((h) => h.id === state.selectedCitizenId);
    if (hh) resetCitizenChatIntro(hh);
  });

  document.querySelectorAll('#tab-citizen .sample-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('citizenLanguageSelect').value = chip.dataset.lang;
      document.getElementById('citizenTextInput').value = chip.dataset.text;
      analyzeCitizenResponse(chip.dataset.text);
    });
  });

  document.getElementById('citizenVoiceForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('citizenTextInput');
    const val = input.value;
    input.value = '';
    analyzeCitizenResponse(val);
  });

  document.getElementById('commitCitizenDeltaBtn').addEventListener('click', async () => {
    if (!state.pendingProposal) return;
    const { householdId, parsed } = state.pendingProposal;
    await api(`/api/households/${householdId}/verify`, {
      method: 'POST',
      body: JSON.stringify({
        demographics: parsed.proposedDemographics,
        channel: `AI Voice Assistant (${parsed.language})`,
        visitSlot: parsed.delta.recommendedWindow,
        migrationNote: parsed.delta.migrationDestination ? `1 relocated to ${parsed.delta.migrationDestination}` : null,
        summary: parsed.detectedEvents.join('; ') || 'Verified citizen response'
      })
    });
    document.getElementById('citizenDiffCard').classList.add('hidden');
    state.pendingProposal = null;
    showToast(`${householdId} verified & retained in Hindsight operational memory!`);
    await refreshAll();
  });

  document.getElementById('discardCitizenDeltaBtn').addEventListener('click', () => {
    state.pendingProposal = null;
    document.getElementById('citizenDiffCard').classList.add('hidden');
  });

  // Enumerator Filters & Offline Mode
  ['enumSearchInput', 'enumWardFilter', 'enumStatusFilter'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderEnumeratorRegistry);
  });

  document.getElementById('offlineModeToggle').addEventListener('change', (e) => {
    state.offlineMode = e.target.checked;
    updateOfflineUI();
    loadEnumeratorDetail(state.selectedEnumId);
  });

  document.getElementById('syncOfflineBtn').addEventListener('click', async () => {
    if (!state.offlineQueue.length) return;
    const res = await api('/api/sync-offline', {
      method: 'POST',
      body: JSON.stringify({ items: state.offlineQueue })
    });
    state.offlineQueue = [];
    state.offlineMode = false;
    document.getElementById('offlineModeToggle').checked = false;
    updateOfflineUI();
    showToast(`Synchronized ${res.syncedCount} offline household record(s) securely.`);
    await refreshAll();
  });

  // Register Modal
  const modal = document.getElementById('registerModal');
  const closeModal = () => modal.classList.add('hidden');
  document.getElementById('openRegisterModalBtn').addEventListener('click', () => modal.classList.remove('hidden'));
  document.getElementById('closeRegisterModalBtn').addEventListener('click', closeModal);
  document.getElementById('cancelRegisterBtn').addEventListener('click', closeModal);

  document.getElementById('registerHouseholdForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    const res = await api('/api/households', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    closeModal();
    e.target.reset();
    state.selectedEnumId = res.household.id;
    showToast(`Registered ${res.household.id} (${res.household.headName}) and retained in Hindsight.`);
    await refreshAll();
  });

  // Government Scale & Memory Filter
  document.querySelectorAll('.scale-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.govScale = btn.dataset.scale;
      document.querySelectorAll('.scale-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderGovernmentPortal();
    });
  });

  document.querySelectorAll('.mem-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.memoryFilter = btn.dataset.op;
      document.querySelectorAll('.mem-pill').forEach((b) => b.classList.toggle('active', b === btn));
      renderMemoryStream();
    });
  });

  // Hindsight Cloud Modal & Live Console
  const cloudModal = document.getElementById('hindsightModal');
  const openCloudModal = () => cloudModal.classList.remove('hidden');
  const closeCloudModal = () => cloudModal.classList.add('hidden');
  document.getElementById('hindsightCloudBtn').addEventListener('click', openCloudModal);
  document.getElementById('openCloudModalFromGovBtn').addEventListener('click', openCloudModal);
  document.getElementById('closeCloudModalBtn').addEventListener('click', closeCloudModal);
  document.getElementById('cancelCloudModalBtn').addEventListener('click', closeCloudModal);

  document.getElementById('hindsightConfigForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const baseUrl = document.getElementById('cloudBaseUrlInput').value;
    const bankId = document.getElementById('cloudBankIdInput').value;
    const apiKey = document.getElementById('cloudApiKeyInput').value;
    try {
      const res = await api('/api/hindsight/config', {
        method: 'POST',
        body: JSON.stringify({ baseUrl, bankId, apiKey })
      });
      state.cloudStatus = res.status;
      document.getElementById('cloudApiKeyInput').value = '';
      renderCloudStatus();
      closeCloudModal();
      showToast(`Connected to Hindsight Cloud bank "${res.status.bankId}"!`);
    } catch (err) {
      document.getElementById('cloudModalStatus').textContent = err.message;
      showToast(err.message);
    }
  });

  document.getElementById('disconnectCloudBtn').addEventListener('click', async () => {
    const res = await api('/api/hindsight/disconnect', { method: 'POST' });
    state.cloudStatus = res.status;
    renderCloudStatus();
    closeCloudModal();
    showToast('Disconnected Hindsight Cloud — switched to local engine.');
  });

  document.getElementById('seedCloudBankBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/hindsight/seed', { method: 'POST' });
      state.cloudStatus = res.status;
      renderCloudStatus();
      showToast(`Seeded ${res.seededCount} records into Hindsight Cloud bank "${res.bankId}".`);
      await refreshAll();
    } catch (err) {
      showToast(err.message);
      if (err.message.includes('API key')) openCloudModal();
    }
  });

  document.querySelectorAll('.cloud-query-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('cloudQueryInput').value = chip.dataset.q;
    });
  });

  async function runCloudQuery(endpoint, modeLabel) {
    const query = document.getElementById('cloudQueryInput').value.trim();
    if (!query) {
      showToast('Enter a query or click a sample chip first.');
      return;
    }
    const out = document.getElementById('cloudQueryOutput');
    out.classList.remove('hidden');
    out.textContent = `Running ${modeLabel}...`;
    try {
      const res = await api(endpoint, {
        method: 'POST',
        body: JSON.stringify({ query })
      });
      state.cloudStatus = res.status;
      renderCloudStatus();
      const sourceBadge = res.source === 'hindsight-cloud' ? `Hindsight Cloud (${res.bankId})` : 'Local Fallback';
      let bodyText = '';
      if (res.result?.text) {
        bodyText = res.result.text;
      } else if (Array.isArray(res.result?.results)) {
        bodyText = res.result.results.length
          ? res.result.results.map((r, i) => `${i + 1}. ${r.text || r.content || JSON.stringify(r)}`).join('\n')
          : 'No matching memories found in bank yet. Try clicking "Seed Demo Households to Cloud" first.';
      } else {
        bodyText = JSON.stringify(res.result, null, 2);
      }

      out.innerHTML = `
        <div class="cloud-output-meta">
          <strong>${escapeHtml(modeLabel)} • ${escapeHtml(sourceBadge)}</strong>
          <span>${escapeHtml(new Date().toLocaleTimeString())}</span>
        </div>
        <div>${escapeHtml(bodyText)}</div>
      `;
      await refreshAll();
    } catch (err) {
      out.textContent = `Error: ${err.message}`;
    }
  }

  document.getElementById('runRecallBtn').addEventListener('click', () =>
    runCloudQuery('/api/hindsight/recall-query', 'Recall Facts')
  );
  document.getElementById('runReflectBtn').addEventListener('click', () =>
    runCloudQuery('/api/hindsight/reflect-query', 'Reflect & Synthesize')
  );

  setupSpeechRecognition();
}

// ---------------- Boot ----------------
initMemoryCanvas();
setupScrollReveal();
bindEvents();
refreshAll().catch((err) => showToast(`Failed to load JANSMRITI: ${err.message}`));
