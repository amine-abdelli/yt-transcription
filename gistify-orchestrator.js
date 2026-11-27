/* ============================================================================
 * Gistify orchestrator — wires GistifyPanel to the existing transcript/Claude APIs
 *
 * Loads AFTER: claude-summary.js, gistify-api.js, panel.js, content.js
 * Overrides the "summarize" flow to render in the inline panel instead of a modal.
 * Keeps transcript download, sponsor skip, settings, popup msg flow untouched.
 * ========================================================================= */

(function () {
  console.log('[Gistify] orchestrator loaded');

  // shared state for current video
  let currentRun = null; // { language, length, transcript, summary, claims, quotes, category, factCheckable }

  // length → upstream summaryMode mapping
  function modeForLength(length) {
    if (length === 'tldr') return 'express';
    if (length === 'detailed') return 'detailed';
    return 'bullets'; // 'normal' => key points + takeaway
  }
  function lengthLabel(length) {
    if (length === 'tldr') return 'TL;DR';
    if (length === 'detailed') return 'Detailed';
    return 'Normal';
  }

  // map our category names to display tags
  const CATEGORY_LABEL = {
    news: 'News & Analysis',
    review: 'Review',
    lecture: 'Lecture',
    opinion: 'Opinion',
    interview: 'Interview',
    tutorial: 'Tutorial',
    recipe: 'Recipe',
    vlog: 'Vlog',
    entertainment: 'Entertainment',
    other: ''
  };

  // ---------- main flow ------------------------------------------------------
  async function runSummarize({ length }) {
    const apiKey = await getApiKey();
    if (!apiKey) {
      window.GistifyPanel.showError('Configure your Claude API key in extension settings to generate summaries.');
      return;
    }

    const language = await getLanguagePreference();
    currentRun = { language, length };

    window.GistifyPanel.showLoading('Reading transcript…');

    // 1. transcript with timestamps (for claim/quote anchoring)
    const tx = await getTranscript(true);
    if (!tx.success) {
      window.GistifyPanel.showError('Failed to read transcript: ' + tx.error);
      return;
    }
    currentRun.transcript = tx.transcript;
    currentRun.title = tx.title;

    // 2. parallel: detect category + summary + claims/quotes
    window.GistifyPanel.showLoading('Analyzing video type…');
    const [catRes, summaryRes, extractRes] = await Promise.all([
      detectVideoCategory(tx.transcript, apiKey),
      generateSummary(tx.transcript, apiKey, modeForLength(length)),
      extractClaimsAndQuotes(tx.transcript, apiKey, language)
    ]);

    if (!summaryRes.success) {
      window.GistifyPanel.showError('Could not generate summary: ' + summaryRes.error);
      return;
    }

    currentRun.category = catRes.category || 'other';
    currentRun.factCheckable = !!catRes.factCheckable;
    currentRun.summaryData = summaryRes.data || null; // structured → rendered as cards
    currentRun.summary = summaryRes.summary;          // plain text → copy / save
    currentRun.claims = currentRun.factCheckable ? (extractRes.claims || []) : [];
    currentRun.quotes = extractRes.quotes || [];

    renderCurrent();
  }

  function renderCurrent() {
    if (!currentRun) return;
    window.GistifyPanel.showResult({
      summary: currentRun.summary,
      summaryData: currentRun.summaryData,
      claims: currentRun.claims,
      quotes: currentRun.quotes,
      category: CATEGORY_LABEL[currentRun.category] || '',
      lengthLabel: lengthLabel(currentRun.length)
    });
  }

  // ---------- fact check -----------------------------------------------------
  async function runFactCheck(claimId) {
    if (!currentRun) return;
    const apiKey = await getApiKey();
    if (!apiKey) {
      window.GistifyPanel.showError('Configure your Claude API key to fact-check claims.');
      return;
    }

    if (claimId === 'all') {
      const pending = currentRun.claims.filter(c => !c.verdict || c.verdict === 'idle' || c.verdict === 'unverified');
      // mark all pending → 'pending' visually
      pending.forEach(c => c.verdict = 'pending');
      renderCurrent();
      // run in sequence so the panel updates progressively
      for (const c of pending) {
        const res = await factCheckClaim(c.text, apiKey, currentRun.language);
        Object.assign(c, {
          verdict: res.verdict,
          note: res.note,
          sources: res.sources || []
        });
        renderCurrent();
      }
      return;
    }

    const claim = currentRun.claims.find(c => c.id === claimId);
    if (!claim) return;
    claim.verdict = 'pending';
    renderCurrent();
    const res = await factCheckClaim(claim.text, apiKey, currentRun.language);
    Object.assign(claim, { verdict: res.verdict, note: res.note, sources: res.sources || [] });
    renderCurrent();
  }

  // ---------- aux actions ----------------------------------------------------
  function copySummary() {
    if (!currentRun) return;
    navigator.clipboard.writeText(currentRun.summary || '');
  }
  function saveSummary() {
    if (!currentRun) return;
    const safe = (currentRun.title || 'summary').replace(/[^a-z0-9]/gi, '_').slice(0, 100);
    const blob = new Blob([currentRun.summary || ''], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `gistify_${safe}.txt`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  async function translateSummary() {
    if (!currentRun) return;
    const apiKey = await getApiKey();
    if (!apiKey) return;
    const target = prompt('Translate summary to (language code, e.g. en, fr, es, de):', 'en');
    if (!target) return;
    window.GistifyPanel.showLoading('Translating…');
    try {
      if (currentRun.summaryData) {
        // translate the structured summary, keeping emoji / style / timestamps
        const d = await callClaude({
          apiKey,
          model: CLAUDE_MODELS.fast,
          thinking: { type: 'disabled' },
          maxTokens: 4000,
          outputFormat: { type: 'json_schema', schema: SUMMARY_SCHEMA },
          system: `Translate every human-readable string of this JSON summary to ${target} (headline, overview, titles, labels, texts). Keep the "emoji", "style" and "ts" values unchanged and keep exactly the same structure.`,
          messages: [{ role: 'user', content: JSON.stringify(currentRun.summaryData) }]
        });
        const translated = parseSummaryData(claudeText(d));
        if (translated) {
          currentRun.summaryData = translated;
          currentRun.summary = summaryDataToText(translated);
        }
      } else {
        const d = await callClaude({
          apiKey,
          model: CLAUDE_MODELS.fast,
          thinking: { type: 'disabled' },
          maxTokens: 2000,
          system: `Translate the following text to ${target}. Keep the bullet points and structure. Output translation only.`,
          messages: [{ role: 'user', content: currentRun.summary }]
        });
        const t = claudeText(d);
        if (t) currentRun.summary = t.trim();
      }
      renderCurrent();
    } catch (e) {
      window.GistifyPanel.showError('Translation failed: ' + e.message);
    }
  }

  // ---------- event wiring ---------------------------------------------------
  window.addEventListener('gistify:summarize',  e => runSummarize({ length: e.detail?.length || 'normal' }));
  window.addEventListener('gistify:regenerate', () => runSummarize({ length: currentRun?.length || 'normal' }));
  window.addEventListener('gistify:fact-check', e => runFactCheck(e.detail?.claimId));
  window.addEventListener('gistify:copy',       copySummary);
  window.addEventListener('gistify:save',       saveSummary);
  window.addEventListener('gistify:translate',  translateSummary);

  // ---------- mount idle panel + override the existing dropdown call ---------
  function mountWhenReady() {
    const tryMount = () => {
      if (!document.querySelector('ytd-watch-metadata #bottom-row')) return false;
      window.GistifyPanel.mount();
      window.GistifyPanel.showIdle();
      return true;
    };
    if (tryMount()) return;
    const iv = setInterval(() => { if (tryMount()) clearInterval(iv); }, 500);
    setTimeout(() => clearInterval(iv), 15000);
  }
  mountWhenReady();

  // Re-mount on YouTube SPA nav (poll the document each 2s)
  let lastVid = null;
  setInterval(() => {
    const vid = new URLSearchParams(location.search).get('v');
    if (!vid) return;
    if (vid !== lastVid) {
      lastVid = vid;
      currentRun = null;
      // give YT time to redraw #secondary
      setTimeout(() => {
        if (!document.getElementById('gistify-mount')) mountWhenReady();
        else window.GistifyPanel.showIdle();
      }, 1200);
    }
  }, 2000);

  // ---------- override the legacy modal-based summarize handler --------------
  // The existing dropdown calls window.handleSummarize(includeTimestamps, mode).
  // We keep its signature but route everything to the panel.
  const legacyMap = { express: 'tldr', bullets: 'normal', detailed: 'detailed' };
  window.handleSummarize = function (_includeTs, summaryMode = 'detailed') {
    const length = legacyMap[summaryMode] || 'normal';
    runSummarize({ length });
  };

  // The fact-check button in the old modal is gone; legacy handler is now no-op
  window.handleFactCheck = function () {
    if (!currentRun) {
      runSummarize({ length: 'normal' });
    } else {
      runFactCheck('all');
    }
  };

  console.log('[Gistify] handlers overridden, panel mounted');
})();
