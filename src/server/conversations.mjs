// Official documented ConversationService client (see conversations skill).
// Resolves human-readable conversation titles cleanly without probing undocumented APIs.
export class ConversationResolver {
  constructor({ env = process.env, fetchFn = globalThis.fetch, ttlMs = 60_000, maxEntries = 200 } = {}) {
    this.env = env;
    this.fetchFn = fetchFn;
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.cache = new Map();
  }

  warmTitle(conversationId) {
    const id = String(conversationId || '').trim();
    if (!id) return;
    this.resolveTitle(id).catch(() => {});
  }

  get address() {
    return this.env.ANTIGRAVITY_LS_ADDRESS || '';
  }

  get csrfToken() {
    return this.env.ANTIGRAVITY_CSRF_TOKEN || '';
  }

  shortId(conversationId) {
    const s = String(conversationId || '').trim();
    return s ? s.slice(0, 8) : 'unknown';
  }

  async resolveTitle(conversationId) {
    const id = String(conversationId || '').trim();
    if (!id) return 'Unknown Conversation';
    const cached = this.cache.get(id);
    if (cached && Date.now() - cached.at < this.ttlMs) {
      return cached.title;
    }
    if (!this.address || !this.csrfToken || typeof this.fetchFn !== 'function') {
      return `Chat ${this.shortId(id)}`;
    }
    try {
      const res = await this.fetchFn(
        `http://${this.address}/product.v1.ConversationService/GetConversation`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-antigravity-csrf-token': this.csrfToken,
          },
          body: JSON.stringify({ conversationId: id }),
          signal: AbortSignal.timeout(1500),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const conv = data?.conversation || data;
      const title =
        String(conv?.annotations?.title || '').trim() ||
        String(conv?.state?.summary || '').trim() ||
        `Chat ${this.shortId(id)}`;
      if (this.cache.size >= this.maxEntries && !this.cache.has(id)) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) this.cache.delete(oldestKey);
      }
      this.cache.set(id, { title, at: Date.now() });
      return title;
    } catch {
      return cached?.title || `Chat ${this.shortId(id)}`;
    }
  }
}
