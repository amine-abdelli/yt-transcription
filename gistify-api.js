/* ============================================================================
 * Gistify additions to claude-summary.js
 * - detectVideoCategory: classify video type (news/info → enable fact-check)
 * - extractClaimsAndQuotes: pull verifiable affirmations + key quotes w/ timestamps
 * - factCheckClaim: verify a single claim (Claude + web search), return verdict + sources
 * ========================================================================= */

/**
 * Detect the video category. Returns one of:
 *   'news', 'review', 'lecture', 'tutorial', 'opinion', 'interview',
 *   'recipe', 'vlog', 'entertainment', 'other'
 * Fact-checking is meaningful for: news, review, lecture, opinion, interview.
 */
async function detectVideoCategory(transcript, apiKey) {
  try {
    if (!apiKey || !transcript) return { success: false, category: 'other', factCheckable: false };

    const sample = transcript.slice(0, 4000);
    const data = await callClaude({
      apiKey,
      model: CLAUDE_MODELS.fast,
      thinking: { type: 'disabled' },
      maxTokens: 16,
      system: 'You classify YouTube videos. Reply with ONLY one word from: news, review, lecture, opinion, interview, tutorial, recipe, vlog, entertainment, other.',
      messages: [{ role: 'user', content: 'Classify this transcript:\n\n' + sample }]
    });
    const raw = (claudeText(data) || 'other').toLowerCase().replace(/[^a-z]/g, '');
    const allowed = ['news','review','lecture','opinion','interview','tutorial','recipe','vlog','entertainment','other'];
    const category = allowed.includes(raw) ? raw : 'other';
    const factCheckable = ['news','review','lecture','opinion','interview'].includes(category);
    return { success: true, category, factCheckable };
  } catch (err) {
    console.error('[Gistify] detectVideoCategory failed:', err);
    return { success: false, category: 'other', factCheckable: false };
  }
}

// JSON schema enforced by Claude structured outputs (guaranteed-valid JSON)
const CLAIMS_AND_QUOTES_SCHEMA = {
  type: 'object',
  properties: {
    claims: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          ts: { type: 'string' }
        },
        required: ['text', 'ts'],
        additionalProperties: false
      }
    },
    quotes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          speaker: { type: ['string', 'null'] },
          role: { type: ['string', 'null'] },
          ts: { type: 'string' }
        },
        required: ['text', 'speaker', 'role', 'ts'],
        additionalProperties: false
      }
    }
  },
  required: ['claims', 'quotes'],
  additionalProperties: false
};

/**
 * Extract verifiable claims + memorable quotes from a transcript w/ timestamps.
 * Expects transcript lines like "[1:23] some text".
 *
 * Returns: { success, claims: [{id, text, ts}], quotes: [{text, speaker, role, ts}] }
 */
async function extractClaimsAndQuotes(transcript, apiKey, language = 'en') {
  try {
    if (!apiKey) throw new Error('Claude API key is required.');
    if (!transcript || transcript.trim().length === 0) throw new Error('Transcript is empty.');

    const langName = { fr: 'French', en: 'English', es: 'Spanish', de: 'German' }[language] || 'English';

    const data = await callClaude({
      apiKey,
      model: CLAUDE_MODELS.fast,
      thinking: { type: 'disabled' },
      maxTokens: 2000,
      outputFormat: { type: 'json_schema', schema: CLAIMS_AND_QUOTES_SCHEMA },
      system: `You analyze YouTube transcripts (with timestamps like [MM:SS]) and extract two things in ${langName}:

1. CLAIMS: 4-8 specific, verifiable factual affirmations made in the video. Each claim must:
   - Be a single statement of fact (not opinion, not vague generalization)
   - Be checkable against external sources (statistics, dates, events, specific figures, named people, quoted decisions, etc.)
   - Include the timestamp where it appears
   - Be self-contained and understandable without surrounding context

2. QUOTES: 2-4 memorable, well-phrased excerpts spoken in the video. Each quote must:
   - Be a near-verbatim line worth remembering
   - Include speaker name if identifiable (else null)
   - Include speaker role/title if obvious (else null)
   - Include the timestamp

Respond with JSON: { "claims": [{"text": "...", "ts": "1:23"}], "quotes": [{"text": "...", "speaker": "...", "role": "...", "ts": "1:23"}] }`,
      messages: [{ role: 'user', content: 'Transcript:\n\n' + transcript }]
    });

    const content = claudeText(data) || '{}';
    let parsed;
    try { parsed = JSON.parse(content); } catch { parsed = { claims: [], quotes: [] }; }

    const claims = (parsed.claims || []).map((c, i) => ({
      id: 'c' + i,
      text: c.text || '',
      ts: c.ts || c.timestamp || null,
      verdict: 'idle'
    })).filter(c => c.text);

    const quotes = (parsed.quotes || []).map(q => ({
      text: q.text || '',
      speaker: q.speaker || null,
      role: q.role || null,
      ts: q.ts || q.timestamp || null
    })).filter(q => q.text);

    return { success: true, claims, quotes };
  } catch (err) {
    console.error('[Gistify] extractClaimsAndQuotes failed:', err);
    return { success: false, error: err.message, claims: [], quotes: [] };
  }
}

/**
 * Fact-check a single claim with Claude and its server-side web_search tool.
 * Returns verdict + grounded explanation + real cited URLs retrieved from the web.
 * Verdict ∈ 'verified' | 'disputed' | 'false' | 'unverified'.
 */
async function factCheckClaim(claimText, apiKey, language = 'en') {
  try {
    if (!apiKey) throw new Error('Claude API key is required.');
    if (!claimText) throw new Error('No claim text.');

    const langName = { fr: 'French', en: 'English', es: 'Spanish', de: 'German' }[language] || 'English';

    // Claude runs the searches itself; citations on its answer point to the pages it retrieved.
    const data = await callClaude({
      apiKey,
      model: CLAUDE_MODELS.factCheck,
      effort: 'medium',
      maxTokens: 4096,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
      system: `You are a rigorous fact-checker. Always search the web before answering — never rely on memory alone. Then respond in ${langName} with this exact JSON and nothing else (no markdown fences, no text before or after):
{
  "verdict": "verified" | "disputed" | "false" | "unverified",
  "note": "2-3 sentence explanation grounded in what you found online, in ${langName}",
  "sources": [
    { "name": "Publication or site name", "url": "https://full-url-you-retrieved", "date": "YYYY-MM-DD or YYYY-MM or YYYY" }
  ]
}

Verdict rules:
- "verified"   — clearly confirmed by reliable sources found online
- "disputed"   — partially true, contested, or lacking consensus across sources
- "false"      — contradicted by reliable evidence found online
- "unverified" — not enough credible information found to make a call

Sources: only include URLs you actually retrieved. Up to 3. Prefer primary sources (official sites, major newswires, peer-reviewed papers). Empty array if nothing credible found.`,
      messages: [{ role: 'user', content: 'Fact-check this claim: ' + claimText }]
    });

    const blocks = data.content || [];

    // Every page the search tool returned (used to validate URLs + get page age)
    const retrieved = {};
    blocks
      .filter(b => b.type === 'web_search_tool_result' && Array.isArray(b.content))
      .forEach(b => b.content.forEach(r => { if (r.url) retrieved[normalizeUrl(r.url)] = r; }));

    // The final answer is the text written after the last search result
    const lastSearchIdx = blocks.map(b => b.type).lastIndexOf('web_search_tool_result');
    const answerBlocks = blocks.slice(lastSearchIdx + 1);
    const rawText = claudeText(data, answerBlocks);

    // Collect cited URLs (real pages retrieved by the search tool)
    const citedSources = {};
    answerBlocks.forEach(b => (b.citations || []).forEach(c => {
      if (c.type === 'web_search_result_location' && c.url && !citedSources[normalizeUrl(c.url)]) {
        citedSources[normalizeUrl(c.url)] = {
          url: c.url,
          name: c.title || extractDomain(c.url),
          domain: extractDomain(c.url),
          date: retrieved[normalizeUrl(c.url)]?.page_age || null
        };
      }
    }));

    // Parse the JSON block Claude wrote
    const jsonMatch = rawText.replaceAll(/```json|```/g, '').trim().match(/\{[\s\S]*\}/);
    let parsed;
    try { parsed = JSON.parse(jsonMatch?.[0] || '{}'); }
    catch { parsed = { verdict: 'unverified', note: rawText || 'Could not parse response.', sources: [] }; }

    const verdict = ['verified', 'disputed', 'false', 'unverified'].includes(parsed.verdict)
      ? parsed.verdict : 'unverified';

    // Keep model-written sources (have dates/names) only if they were actually retrieved,
    // then add cited URLs not already listed
    const hasRetrieved = Object.keys(retrieved).length > 0;
    const modelSources = (Array.isArray(parsed.sources) ? parsed.sources : [])
      .filter(s => s.url && (!hasRetrieved || retrieved[normalizeUrl(s.url)]))
      .map(s => ({ name: s.name || extractDomain(s.url), url: s.url, domain: extractDomain(s.url), date: s.date || null }));

    const modelUrls = new Set(modelSources.map(s => normalizeUrl(s.url)));
    const extraSources = Object.entries(citedSources).filter(([u]) => !modelUrls.has(u)).map(([, s]) => s);
    const sources = [...modelSources, ...extraSources].slice(0, 3);

    return { success: true, verdict, note: parsed.note || '', sources };
  } catch (err) {
    console.error('[Gistify] factCheckClaim failed:', err);
    return { success: false, verdict: 'unverified', note: err.message, sources: [] };
  }
}

function extractDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return url; }
}

function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.toString().replace(/\/$/, '');
  } catch { return url; }
}
