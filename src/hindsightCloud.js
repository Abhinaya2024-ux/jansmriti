/**
 * REST client for Hindsight Cloud (Vectorize Hindsight API).
 * Supports /v1/default/banks/{bank_id}/memories (Retain),
 * /v1/default/banks/{bank_id}/memories/recall (Recall),
 * and /v1/default/banks/{bank_id}/reflect (Reflect).
 */
export class HindsightCloudClient {
  constructor({
    baseUrl = process.env.HINDSIGHT_API_URL || 'https://api.hindsight.vectorize.io',
    apiKey = process.env.HINDSIGHT_API_KEY || '',
    bankId = process.env.HINDSIGHT_BANK_ID || 'jansmriti-hyderabad',
    fetchImpl = globalThis.fetch
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey.trim();
    this.bankId = bankId.trim() || 'jansmriti-hyderabad';
    this.fetch = fetchImpl;
    this.lastSyncAt = null;
    this.lastError = null;
    this.cloudCallCount = 0;
  }

  isConfigured() {
    return Boolean(this.apiKey && this.bankId);
  }

  configure({ baseUrl, apiKey, bankId }) {
    if (baseUrl !== undefined && String(baseUrl).trim()) {
      this.baseUrl = String(baseUrl).trim().replace(/\/+$/, '');
    }
    if (apiKey !== undefined) {
      this.apiKey = String(apiKey).trim();
    }
    if (bankId !== undefined && String(bankId).trim()) {
      this.bankId = String(bankId).trim();
    }
    this.lastError = null;
  }

  getPublicStatus() {
    const maskedKey = this.apiKey
      ? `${this.apiKey.slice(0, 6)}••••${this.apiKey.slice(-4)}`
      : '';
    return {
      connected: this.isConfigured(),
      baseUrl: this.baseUrl,
      bankId: this.bankId,
      maskedKey,
      cloudCallCount: this.cloudCallCount,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError
    };
  }

  async request(path, { method = 'POST', body = undefined } = {}) {
    if (!this.isConfigured()) {
      throw new Error('Hindsight Cloud API key is not configured.');
    }
    const url = `${this.baseUrl}${path}`;
    const res = await this.fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }

    if (!res.ok) {
      const msg = parsed?.detail || parsed?.error || parsed?.message || `HTTP ${res.status}`;
      this.lastError = msg;
      throw new Error(`Hindsight Cloud error (${res.status}): ${msg}`);
    }

    this.cloudCallCount += 1;
    this.lastSyncAt = new Date().toISOString();
    this.lastError = null;
    return parsed;
  }

  /**
   * Ensure the memory bank exists or update its mission/disposition.
   */
  async ensureBank() {
    const encodedBank = encodeURIComponent(this.bankId);
    try {
      return await this.request(`/v1/default/banks/${encodedBank}`, {
        method: 'PUT',
        body: {
          name: 'JANSMRITI Census Memory Bank',
          mission:
            'Retain verified household census states, migration deltas, visit availability windows, and enumerator anomaly feedback across survey cycles.'
        }
      });
    } catch {
      // Fallback: some deployments auto-create banks on first retain/recall
      return this.recall('Verify connection for JANSMRITI household bank', { budget: 'low' });
    }
  }

  /**
   * Retain one or more memory items into Hindsight Cloud.
   */
  async retain(items) {
    const encodedBank = encodeURIComponent(this.bankId);
    const normalizedItems = (Array.isArray(items) ? items : [items]).map((item) =>
      typeof item === 'string' ? { content: item } : item
    );
    return this.request(`/v1/default/banks/${encodedBank}/memories`, {
      method: 'POST',
      body: { items: normalizedItems }
    });
  }

  /**
   * Recall relevant facts from Hindsight Cloud using TEMPR retrieval.
   */
  async recall(query, { budget = 'mid', maxTokens = 2048 } = {}) {
    const encodedBank = encodeURIComponent(this.bankId);
    return this.request(`/v1/default/banks/${encodedBank}/memories/recall`, {
      method: 'POST',
      body: { query, budget, max_tokens: maxTokens }
    });
  }

  /**
   * Reflect across retained household records and visit outcomes to synthesize guidance.
   */
  async reflect(query, { budget = 'mid' } = {}) {
    const encodedBank = encodeURIComponent(this.bankId);
    return this.request(`/v1/default/banks/${encodedBank}/reflect`, {
      method: 'POST',
      body: { query, budget }
    });
  }
}
