// Claude (Anthropic) API integration for video transcript summarization

/* ============================================================================
 * Claude API client
 * - Calls the Messages API directly from the browser with the user's own key,
 *   which requires the `anthropic-dangerous-direct-browser-access` header (CORS).
 * - Model choice:
 *     fast      → Claude Haiku 5.5: summaries, classification, claim extraction,
 *                 sponsor detection, translation (fastest, very cheap)
 *     factCheck → Claude Sonnet 5.5: fact-checking with web search, where weighing
 *                 sources matters more than raw speed
 * ========================================================================= */
const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_API_VERSION = '2023-06-01';
const CLAUDE_MODELS = {
    fast: 'claude-haiku-5-5',
    factCheck: 'claude-sonnet-5-5'
};
const CLAUDE_MODEL_LABEL = 'Claude Haiku 5.5';

/**
 * Call the Claude Messages API.
 * @param {object} opts
 * @param {string} opts.apiKey - Anthropic API key (sk-ant-…)
 * @param {string} [opts.model] - Model ID (defaults to CLAUDE_MODELS.fast)
 * @param {string} [opts.system] - System prompt
 * @param {Array}  opts.messages - [{ role: 'user', content: '…' }]
 * @param {number} [opts.maxTokens] - Hard cap on output (thinking included)
 * @param {object} [opts.thinking] - e.g. { type: 'disabled' } (Haiku only)
 * @param {string} [opts.effort] - 'low' | 'medium' | 'high'
 * @param {object} [opts.outputFormat] - Structured output, e.g. { type: 'json_schema', schema }
 * @param {Array}  [opts.tools] - Tools, e.g. the server-side web_search tool
 * @returns {Promise<object>} API response; `content` holds every block, including
 *   those from `pause_turn` continuations (long web-search turns)
 */
async function callClaude({ apiKey, model = CLAUDE_MODELS.fast, system, messages, maxTokens = 1024, thinking, effort, outputFormat, tools, maxContinuations = 2 }) {
    if (!apiKey) throw new Error('Claude API key is required.');

    const body = { model, max_tokens: maxTokens };
    if (system) body.system = system;
    if (thinking) body.thinking = thinking;
    const outputConfig = {};
    if (effort) outputConfig.effort = effort;
    if (outputFormat) outputConfig.format = outputFormat;
    if (Object.keys(outputConfig).length) body.output_config = outputConfig;
    if (tools) body.tools = tools;

    const allContent = [];
    let data = null;

    for (let turn = 0; turn <= maxContinuations; turn++) {
        const conversation = allContent.length
            ? [...messages, { role: 'assistant', content: allContent }]
            : messages;
        data = await claudeFetch(apiKey, { ...body, messages: conversation });
        allContent.push(...(data.content || []));
        // Server tools (web search) can pause a long turn: send it back so Claude continues
        if (data.stop_reason !== 'pause_turn') break;
    }

    if (data.stop_reason === 'refusal') throw new Error('Claude declined to answer this request.');
    return { ...data, content: allContent };
}

async function claudeFetch(apiKey, body, attempt = 0) {
    const response = await fetch(CLAUDE_API_URL, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': CLAUDE_API_VERSION,
            'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify(body)
    });

    if (!response.ok) {
        // Retry once on rate limit / overload / transient server error
        if (attempt === 0 && [429, 500, 529].includes(response.status)) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            return claudeFetch(apiKey, body, 1);
        }
        const errorData = await response.json().catch(() => ({}));
        console.error('[Claude] API Error:', errorData);
        throw new Error(errorData.error?.message || `Claude API request failed (${response.status})`);
    }
    return response.json();
}

/**
 * Concatenate the text blocks of a Claude response (thinking / tool blocks are ignored).
 * @param {object} data - API response
 * @param {Array} [blocks] - Subset of content blocks to read (defaults to all)
 */
function claudeText(data, blocks = data?.content) {
    return (blocks || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
}

/**
 * Convert a timestamp string (e.g., "1:45", "10:30", "1:05:30") to seconds
 * @param {string|number} timestamp - The timestamp to convert
 * @returns {number|null} The timestamp in seconds, or null if invalid
 */
function timestampToSeconds(timestamp) {
    // If already a number, return it
    if (typeof timestamp === 'number') {
        return timestamp;
    }

    // If not a string, return null
    if (typeof timestamp !== 'string') {
        return null;
    }

    // Remove brackets if present [1:45] -> 1:45
    timestamp = timestamp.replace(/[\[\]]/g, '').trim();

    // Split by colon
    const parts = timestamp.split(':').map(p => parseInt(p, 10));

    if (parts.some(isNaN)) {
        return null;
    }

    if (parts.length === 2) {
        // MM:SS format
        const [minutes, seconds] = parts;
        return minutes * 60 + seconds;
    } else if (parts.length === 3) {
        // H:MM:SS format
        const [hours, minutes, seconds] = parts;
        return hours * 3600 + minutes * 60 + seconds;
    }

    return null;
}

/**
 * Detect sponsor segments in a transcript with timestamps
 * @param {string} transcript - The video transcript with timestamps (format: [MM:SS] text)
 * @param {string} apiKey - Anthropic API key
 * @returns {Promise<{success: boolean, segments?: Array<{start: number, end: number}>, error?: string}>}
 */
async function detectSponsorSegments(transcript, apiKey) {
    try {
        if (!apiKey) {
            throw new Error('Claude API key is required.');
        }

        if (!transcript || transcript.trim().length === 0) {
            throw new Error('Transcript is empty.');
        }

        console.log('[Claude] Detecting sponsor segments...');
        console.log('[Claude] Transcript length:', transcript.length);
        console.log('[Claude] Transcript preview:', transcript.substring(0, 800));

        const data = await callClaude({
            apiKey,
            model: CLAUDE_MODELS.fast,
            // adaptive thinking (default) at low effort: helps pinpoint where the sponsor segment really ends
            effort: 'low',
            maxTokens: 2000,
            system: `You are a sponsor segment detector for YouTube videos. Your task is to find paid promotional segments in video transcripts.

The transcript has timestamps in format [MM:SS] or [H:MM:SS] at the start of lines.

WHAT TO DETECT (paid promotions / sponsors):
- Brand mentions with promotional language: "This video is sponsored by...", "Thanks to X for sponsoring..."
- Discount codes: "Use code...", "avec le code...", "code promo..."
- Call-to-action for sponsors: "Check out the link...", "lien en description..."
- Common sponsor brands: NordVPN, ExpressVPN, Surfshark, Skillshare, Audible, Squarespace, HelloFresh, Raycon, Ridge, Manscaped, BetterHelp, Honey, Opera GX, Raid Shadow Legends, Athletic Greens, AG1, Dollar Shave Club, etc.

MULTILINGUAL INDICATORS:
- EN: "sponsored by", "thanks to [brand] for", "use my code", "link in description", "check out", "free trial"
- FR: "sponsorisé par", "partenaire", "en partenariat avec", "grâce à", "code promo", "lien en description", "n'hésitez pas à", "merci à [brand]", "cette vidéo est présentée par"
- ES: "patrocinado por", "gracias a", "usa el código", "enlace en la descripción"
- DE: "gesponsert von", "dank", "benutzt den Code", "Link in der Beschreibung"

HOW TO FIND THE END OF SPONSOR:
- Transition words: "anyway", "back to", "moving on", "alright so", "now let's", "bref", "du coup", "donc voilà", "bon", "allez", "revenons à"
- Topic change: when they return to the main video topic
- Usually sponsors last 30 seconds to 2 minutes MAX

IMPORTANT RULES:
1. Return the EXACT timestamps as they appear in the transcript
2. Sponsor segments are typically 30s-90s, rarely over 2 minutes
3. If unsure, be conservative (shorter segment or skip)
4. ONLY detect actual paid promotions, NOT regular product discussions

OUTPUT: Return ONLY a JSON array, no other text.
Format: [{"start": "1:45", "end": "2:30"}]
If no sponsors found: []`,
            messages: [{
                role: 'user',
                content: `Analyze this transcript and find sponsor segments. Return ONLY the JSON array.

TRANSCRIPT:
${transcript}

JSON:`
            }]
        });

        const content = claudeText(data);

        console.log('[Claude] Raw AI response:', content);

        if (!content) {
            console.log('[Claude] Empty response from AI');
            return { success: true, segments: [] };
        }

        // Extract JSON from response (handle cases where AI adds text around it)
        let jsonStr = content;
        const jsonMatch = content.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
            jsonStr = jsonMatch[0];
        }

        // Parse JSON response and convert timestamps to seconds
        try {
            const rawSegments = JSON.parse(jsonStr);
            console.log('[Claude] Parsed segments:', rawSegments);

            if (Array.isArray(rawSegments)) {
                // Convert timestamp strings to seconds
                const segments = rawSegments.map(seg => ({
                    start: timestampToSeconds(seg.start),
                    end: timestampToSeconds(seg.end)
                })).filter(seg => seg.start !== null && seg.end !== null && seg.end > seg.start);

                console.log('[Claude] Converted segments (seconds):', segments);

                // Validate: sponsor segments should be reasonable (< 3 minutes typically)
                const validSegments = segments.filter(seg => {
                    const duration = seg.end - seg.start;
                    if (duration > 180) { // More than 3 minutes is suspicious
                        console.warn('[Claude] Skipping suspicious segment (too long):', seg, 'duration:', duration);
                        return false;
                    }
                    return true;
                });

                return { success: true, segments: validSegments };
            }
            return { success: true, segments: [] };
        } catch (parseError) {
            console.warn('[Claude] Could not parse segments:', content);
            console.warn('[Claude] Parse error:', parseError);
            return { success: true, segments: [] };
        }

    } catch (error) {
        console.error('[Claude] Error detecting sponsors:', error);
        return { success: false, error: error.message };
    }
}

// Structured summary, rendered as cards in the panel (see renderSummaryBody in panel.js)
const SUMMARY_SCHEMA = {
    type: 'object',
    properties: {
        headline: { type: 'string' },
        overview: { type: 'string' },
        sections: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    emoji: { type: 'string' },
                    title: { type: 'string' },
                    style: { type: 'string', enum: ['bullets', 'steps', 'pros', 'cons', 'quotes', 'text', 'callout'] },
                    text: { type: ['string', 'null'] },
                    items: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                label: { type: ['string', 'null'] },
                                text: { type: 'string' },
                                ts: { type: ['string', 'null'] }
                            },
                            required: ['label', 'text', 'ts'],
                            additionalProperties: false
                        }
                    }
                },
                required: ['emoji', 'title', 'style', 'text', 'items'],
                additionalProperties: false
            }
        }
    },
    required: ['headline', 'overview', 'sections'],
    additionalProperties: false
};

/**
 * Parse and sanitize a structured summary.
 * @param {string|object} raw - JSON text (or object) returned by Claude
 * @returns {object|null} { headline, overview, sections } or null if unusable
 */
function parseSummaryData(raw) {
    let d;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
    if (!d || typeof d !== 'object') return null;
    const str = v => (typeof v === 'string' ? v.trim() : '');
    const sections = (Array.isArray(d.sections) ? d.sections : []).map(s => ({
        emoji: str(s.emoji),
        title: str(s.title),
        style: str(s.style) || 'bullets',
        text: str(s.text) || null,
        items: (Array.isArray(s.items) ? s.items : [])
            .map(it => ({ label: str(it && it.label) || null, text: str(it && it.text), ts: str(it && it.ts) || null }))
            .filter(it => it.text || it.label)
    })).filter(s => s.text || s.items.length);
    const data = { headline: str(d.headline), overview: str(d.overview), sections };
    return (data.headline || data.overview || sections.length) ? data : null;
}

/**
 * Plain-text version of a structured summary (used for copy / save).
 * @param {object} d - structured summary
 * @returns {string}
 */
function summaryDataToText(d) {
    if (!d) return '';
    const out = [];
    if (d.headline) out.push(d.headline);
    if (d.overview) out.push(d.overview);
    (d.sections || []).forEach(s => {
        const lines = [`${s.emoji ? s.emoji + ' ' : ''}${s.title || ''}`.trim()].filter(Boolean);
        if (s.text) lines.push(s.text);
        (s.items || []).forEach((it, i) => {
            const bullet = s.style === 'steps' ? `${i + 1}.` : '•';
            const body = s.style === 'quotes'
                ? `“${it.text}”${it.label ? ' — ' + it.label : ''}`
                : `${it.label ? it.label + ' — ' : ''}${it.text}`;
            lines.push(`${bullet} ${body}${it.ts ? ` [${it.ts}]` : ''}`);
        });
        out.push(lines.join('\n'));
    });
    return out.join('\n\n').replace(/\*\*/g, '');
}

/**
 * Generate a summary of the transcript using the Claude API
 * @param {string} transcript - The video transcript text
 * @param {string} apiKey - Anthropic API key
 * @param {string} summaryMode - Mode: 'detailed', 'bullets', or 'express'
 * @returns {Promise<{success: boolean, data?: object, summary?: string, error?: string}>} data = structured summary, summary = plain text
 */
async function generateSummary(transcript, apiKey, summaryMode = 'detailed') {
    try {
        if (!apiKey) {
            throw new Error('Claude API key is required. Please configure it in the extension settings.');
        }

        if (!transcript || transcript.trim().length === 0) {
            throw new Error('Transcript is empty. Cannot generate summary.');
        }

        console.log(`[Claude Summary] Generating ${summaryMode} summary...`);

        // Get language preference
        const languagePreference = await getLanguagePreference();

        // Get sponsor filter preference
        const filterSponsors = await getSponsorFilterPreference();
        console.log(`[Claude Summary] Sponsor filter: ${filterSponsors ? 'enabled' : 'disabled'}`);

        // Map summaryMode to output format
        const outputFormat = summaryMode === 'express' ? 'SHORT' :
                            summaryMode === 'bullets' ? 'BULLET POINTS' : 'DETAILED';

        const config = getSummaryConfig(languagePreference, filterSponsors);

        const data = await callClaude({
            apiKey,
            model: CLAUDE_MODELS.fast,
            thinking: { type: 'disabled' },
            maxTokens: summaryMode === 'express' ? 800 : (summaryMode === 'bullets' ? 2000 : 4000),
            outputFormat: { type: 'json_schema', schema: SUMMARY_SCHEMA },
            system: config.systemPrompt,
            messages: [{
                role: 'user',
                content: config.userPrompt.replace('${transcript}', () => transcript).replace(/\${outputFormat}/g, outputFormat)
            }]
        });

        const raw = claudeText(data);
        if (!raw) {
            throw new Error('No summary generated from the API response.');
        }

        const structured = parseSummaryData(raw);
        if (!structured && data.stop_reason === 'max_tokens') {
            throw new Error('The summary was cut off. Try a shorter length.');
        }

        console.log('[Claude Summary] Summary generated successfully!');

        return {
            success: true,
            data: structured,                                             // rendered as cards in the panel
            summary: structured ? summaryDataToText(structured) : raw    // plain text for copy / save
        };

    } catch (error) {
        console.error('[Claude Summary] Error:', error);
        return {
            success: false,
            error: error.message
        };
    }
}

/**
 * Get the stored Claude (Anthropic) API key
 * @returns {Promise<string|null>}
 */
async function getApiKey() {
    return new Promise((resolve) => {
        chrome.storage.sync.get(['anthropicApiKey'], (result) => {
            resolve(result.anthropicApiKey || null);
        });
    });
}

/**
 * Save the Claude (Anthropic) API key
 * @param {string} apiKey
 * @returns {Promise<void>}
 */
async function saveApiKey(apiKey) {
    return new Promise((resolve) => {
        chrome.storage.sync.set({
            anthropicApiKey: apiKey
        }, () => {
            console.log('[Claude Summary] API key saved');
            resolve();
        });
    });
}

/**
 * Get the stored language preference
 * @returns {Promise<string>}
 */
async function getLanguagePreference() {
    return new Promise((resolve) => {
        chrome.storage.sync.get(['summaryLanguage'], (result) => {
            resolve(result.summaryLanguage || 'fr'); // Default to French
        });
    });
}

/**
 * Get the sponsor filtering preference
 * @returns {Promise<boolean>}
 */
async function getSponsorFilterPreference() {
    return new Promise((resolve) => {
        chrome.storage.sync.get(['filterSponsors'], (result) => {
            resolve(result.filterSponsors !== false); // Default to true (enabled)
        });
    });
}

/**
 * Get summary configuration with the comprehensive prompt
 * @param {string} language - Language code (fr, en, de, es)
 * @param {boolean} filterSponsors - Whether to filter sponsor content
 * @returns {object} Configuration object with system and user prompts
 */
function getSummaryConfig(language, filterSponsors = true) {
    const languageInstructions = {
        fr: 'Always respond in French.',
        en: 'Always respond in English.',
        de: 'Always respond in German.',
        es: 'Always respond in Spanish.'
    };

    const sponsorFilterInstructions = {
        en: `
------------------------------------
SPONSOR SEGMENT HANDLING
------------------------------------
IMPORTANT: IGNORE and DO NOT include any sponsor segments, promotional content, or paid partnerships in your summary.
Sponsor segments typically include:
- Product promotions (NordVPN, Skillshare, Audible, Squarespace, etc.)
- Discount codes and "use my code" mentions
- Affiliate links and "link in description" promotions
- Sponsored messages and paid partnerships
- Self-promotions for merchandise or Patreon

Focus ONLY on the actual educational/entertainment content of the video.
Do NOT mention that you skipped sponsor content.
`,
        fr: `
------------------------------------
GESTION DES SEGMENTS SPONSORISÉS
------------------------------------
IMPORTANT: IGNOREZ et N'INCLUEZ PAS les segments sponsorisés, le contenu promotionnel ou les partenariats payants dans votre résumé.
Les segments sponsorisés comprennent généralement:
- Promotions de produits (NordVPN, Skillshare, Audible, Squarespace, etc.)
- Codes promo et mentions "utilisez mon code"
- Liens affiliés et promotions "lien en description"
- Messages sponsorisés et partenariats payants
- Auto-promotions pour le merchandising ou Patreon

Concentrez-vous UNIQUEMENT sur le contenu éducatif/divertissant réel de la vidéo.
Ne mentionnez PAS que vous avez ignoré le contenu sponsorisé.
`,
        de: `
------------------------------------
UMGANG MIT SPONSOR-SEGMENTEN
------------------------------------
WICHTIG: IGNORIEREN Sie Sponsor-Segmente, Werbeinhalte oder bezahlte Partnerschaften in Ihrer Zusammenfassung.
Sponsor-Segmente umfassen typischerweise:
- Produktwerbung (NordVPN, Skillshare, Audible, Squarespace, etc.)
- Rabattcodes und "benutzt meinen Code" Erwähnungen
- Affiliate-Links und "Link in der Beschreibung" Promotionen
- Gesponserte Nachrichten und bezahlte Partnerschaften
- Eigenwerbung für Merchandise oder Patreon

Konzentrieren Sie sich NUR auf den tatsächlichen Bildungs-/Unterhaltungsinhalt des Videos.
Erwähnen Sie NICHT, dass Sie gesponserte Inhalte übersprungen haben.
`,
        es: `
------------------------------------
MANEJO DE SEGMENTOS PATROCINADOS
------------------------------------
IMPORTANTE: IGNORE y NO INCLUYA segmentos patrocinados, contenido promocional o asociaciones pagas en su resumen.
Los segmentos patrocinados típicamente incluyen:
- Promociones de productos (NordVPN, Skillshare, Audible, Squarespace, etc.)
- Códigos de descuento y menciones de "usa mi código"
- Enlaces de afiliados y promociones de "enlace en la descripción"
- Mensajes patrocinados y asociaciones pagas
- Auto-promociones de merchandising o Patreon

Concéntrese SOLO en el contenido educativo/de entretenimiento real del video.
NO mencione que omitió contenido patrocinado.
`
    };

    // Translated template labels for each language
    const templates = {
        en: {
            // Recipe
            dishName: 'DISH NAME',
            ingredients: 'INGREDIENTS',
            preparation: 'PREPARATION',
            cooking: 'COOKING',
            method: 'Method',
            temperature: 'Temperature',
            time: 'Time',
            tipsVariations: 'TIPS & VARIATIONS',
            // Tutorial
            goal: 'GOAL',
            prerequisites: 'PREREQUISITES',
            stepByStep: 'STEP-BY-STEP PROCESS',
            mistakesToAvoid: 'COMMON MISTAKES TO AVOID',
            proTips: 'PRO TIPS',
            // Product Review
            product: 'PRODUCT',
            pros: 'PROS',
            cons: 'CONS',
            whoIsItFor: 'WHO IS IT FOR?',
            whoShouldSkip: 'WHO SHOULD SKIP IT?',
            verdict: 'VERDICT',
            // News
            headline: 'HEADLINE',
            context: 'CONTEXT',
            keyFacts: 'KEY FACTS',
            stakeholders: 'STAKEHOLDERS',
            implications: 'IMPLICATIONS',
            // Opinion
            mainArgument: 'MAIN ARGUMENT',
            supportingPoints: 'SUPPORTING POINTS',
            counterarguments: 'COUNTERARGUMENTS ADDRESSED',
            conclusion: 'CONCLUSION',
            // Interview
            participants: 'PARTICIPANTS',
            keyInsights: 'KEY INSIGHTS',
            memorableQuotes: 'MEMORABLE QUOTES',
            mainTakeaways: 'MAIN TAKEAWAYS',
            // Educational
            topic: 'TOPIC',
            coreConcept: 'CORE CONCEPT',
            whyItMatters: 'WHY IT MATTERS',
            keyPoints: 'KEY POINTS',
            rememberThis: 'REMEMBER THIS',
            // Motivation
            coreMessage: 'CORE MESSAGE',
            keyPrinciples: 'KEY PRINCIPLES',
            actionableAdvice: 'ACTIONABLE ADVICE',
            powerfulQuotes: 'POWERFUL QUOTES',
            mindsetShift: 'MINDSET SHIFT',
            // Technical
            objective: 'OBJECTIVE',
            toolsSetup: 'TOOLS & SETUP',
            implementation: 'IMPLEMENTATION',
            gotchas: 'GOTCHAS',
            keyConcepts: 'KEY CONCEPTS',
            // Default
            overview: 'OVERVIEW',
            highlights: 'HIGHLIGHTS',
            takeaway: 'TAKEAWAY'
        },
        fr: {
            // Recipe
            dishName: 'NOM DU PLAT',
            ingredients: 'INGRÉDIENTS',
            preparation: 'PRÉPARATION',
            cooking: 'CUISSON',
            method: 'Méthode',
            temperature: 'Température',
            time: 'Temps',
            tipsVariations: 'ASTUCES & VARIANTES',
            // Tutorial
            goal: 'OBJECTIF',
            prerequisites: 'PRÉREQUIS',
            stepByStep: 'ÉTAPES',
            mistakesToAvoid: 'ERREURS À ÉVITER',
            proTips: 'CONSEILS DE PRO',
            // Product Review
            product: 'PRODUIT',
            pros: 'AVANTAGES',
            cons: 'INCONVÉNIENTS',
            whoIsItFor: 'POUR QUI ?',
            whoShouldSkip: 'À ÉVITER SI...',
            verdict: 'VERDICT',
            // News
            headline: 'TITRE',
            context: 'CONTEXTE',
            keyFacts: 'FAITS CLÉS',
            stakeholders: 'ACTEURS IMPLIQUÉS',
            implications: 'IMPLICATIONS',
            // Opinion
            mainArgument: 'ARGUMENT PRINCIPAL',
            supportingPoints: 'POINTS DE SOUTIEN',
            counterarguments: 'CONTRE-ARGUMENTS ABORDÉS',
            conclusion: 'CONCLUSION',
            // Interview
            participants: 'PARTICIPANTS',
            keyInsights: 'IDÉES CLÉS',
            memorableQuotes: 'CITATIONS MÉMORABLES',
            mainTakeaways: 'POINTS À RETENIR',
            // Educational
            topic: 'SUJET',
            coreConcept: 'CONCEPT CENTRAL',
            whyItMatters: 'POURQUOI C\'EST IMPORTANT',
            keyPoints: 'POINTS CLÉS',
            rememberThis: 'À RETENIR',
            // Motivation
            coreMessage: 'MESSAGE PRINCIPAL',
            keyPrinciples: 'PRINCIPES CLÉS',
            actionableAdvice: 'CONSEILS PRATIQUES',
            powerfulQuotes: 'CITATIONS MARQUANTES',
            mindsetShift: 'CHANGEMENT DE MENTALITÉ',
            // Technical
            objective: 'OBJECTIF',
            toolsSetup: 'OUTILS & CONFIGURATION',
            implementation: 'IMPLÉMENTATION',
            gotchas: 'PIÈGES À ÉVITER',
            keyConcepts: 'CONCEPTS CLÉS',
            // Default
            overview: 'APERÇU',
            highlights: 'MOMENTS FORTS',
            takeaway: 'À RETENIR'
        },
        de: {
            // Recipe
            dishName: 'GERICHTNAME',
            ingredients: 'ZUTATEN',
            preparation: 'ZUBEREITUNG',
            cooking: 'KOCHEN',
            method: 'Methode',
            temperature: 'Temperatur',
            time: 'Zeit',
            tipsVariations: 'TIPPS & VARIATIONEN',
            // Tutorial
            goal: 'ZIEL',
            prerequisites: 'VORAUSSETZUNGEN',
            stepByStep: 'SCHRITT-FÜR-SCHRITT',
            mistakesToAvoid: 'HÄUFIGE FEHLER',
            proTips: 'PROFI-TIPPS',
            // Product Review
            product: 'PRODUKT',
            pros: 'VORTEILE',
            cons: 'NACHTEILE',
            whoIsItFor: 'FÜR WEN?',
            whoShouldSkip: 'NICHT GEEIGNET FÜR',
            verdict: 'FAZIT',
            // News
            headline: 'SCHLAGZEILE',
            context: 'KONTEXT',
            keyFacts: 'WICHTIGE FAKTEN',
            stakeholders: 'BETEILIGTE',
            implications: 'AUSWIRKUNGEN',
            // Opinion
            mainArgument: 'HAUPTARGUMENT',
            supportingPoints: 'STÜTZENDE PUNKTE',
            counterarguments: 'GEGENARGUMENTE',
            conclusion: 'SCHLUSSFOLGERUNG',
            // Interview
            participants: 'TEILNEHMER',
            keyInsights: 'WICHTIGE ERKENNTNISSE',
            memorableQuotes: 'DENKWÜRDIGE ZITATE',
            mainTakeaways: 'HAUPTERKENNTNISSE',
            // Educational
            topic: 'THEMA',
            coreConcept: 'KERNKONZEPT',
            whyItMatters: 'WARUM ES WICHTIG IST',
            keyPoints: 'SCHLÜSSELPUNKTE',
            rememberThis: 'MERKE DIR',
            // Motivation
            coreMessage: 'KERNBOTSCHAFT',
            keyPrinciples: 'SCHLÜSSELPRINZIPIEN',
            actionableAdvice: 'PRAKTISCHE RATSCHLÄGE',
            powerfulQuotes: 'STARKE ZITATE',
            mindsetShift: 'DENKWEISE ÄNDERN',
            // Technical
            objective: 'ZIEL',
            toolsSetup: 'WERKZEUGE & EINRICHTUNG',
            implementation: 'IMPLEMENTIERUNG',
            gotchas: 'FALLSTRICKE',
            keyConcepts: 'SCHLÜSSELKONZEPTE',
            // Default
            overview: 'ÜBERBLICK',
            highlights: 'HÖHEPUNKTE',
            takeaway: 'FAZIT'
        },
        es: {
            // Recipe
            dishName: 'NOMBRE DEL PLATO',
            ingredients: 'INGREDIENTES',
            preparation: 'PREPARACIÓN',
            cooking: 'COCCIÓN',
            method: 'Método',
            temperature: 'Temperatura',
            time: 'Tiempo',
            tipsVariations: 'CONSEJOS Y VARIACIONES',
            // Tutorial
            goal: 'OBJETIVO',
            prerequisites: 'PRERREQUISITOS',
            stepByStep: 'PASO A PASO',
            mistakesToAvoid: 'ERRORES COMUNES',
            proTips: 'CONSEJOS PRO',
            // Product Review
            product: 'PRODUCTO',
            pros: 'VENTAJAS',
            cons: 'DESVENTAJAS',
            whoIsItFor: '¿PARA QUIÉN?',
            whoShouldSkip: '¿QUIÉN DEBERÍA EVITARLO?',
            verdict: 'VEREDICTO',
            // News
            headline: 'TITULAR',
            context: 'CONTEXTO',
            keyFacts: 'DATOS CLAVE',
            stakeholders: 'ACTORES INVOLUCRADOS',
            implications: 'IMPLICACIONES',
            // Opinion
            mainArgument: 'ARGUMENTO PRINCIPAL',
            supportingPoints: 'PUNTOS DE APOYO',
            counterarguments: 'CONTRAARGUMENTOS',
            conclusion: 'CONCLUSIÓN',
            // Interview
            participants: 'PARTICIPANTES',
            keyInsights: 'IDEAS CLAVE',
            memorableQuotes: 'CITAS MEMORABLES',
            mainTakeaways: 'PUNTOS PRINCIPALES',
            // Educational
            topic: 'TEMA',
            coreConcept: 'CONCEPTO CENTRAL',
            whyItMatters: 'POR QUÉ IMPORTA',
            keyPoints: 'PUNTOS CLAVE',
            rememberThis: 'RECUERDA ESTO',
            // Motivation
            coreMessage: 'MENSAJE CENTRAL',
            keyPrinciples: 'PRINCIPIOS CLAVE',
            actionableAdvice: 'CONSEJOS PRÁCTICOS',
            powerfulQuotes: 'CITAS PODEROSAS',
            mindsetShift: 'CAMBIO DE MENTALIDAD',
            // Technical
            objective: 'OBJETIVO',
            toolsSetup: 'HERRAMIENTAS Y CONFIGURACIÓN',
            implementation: 'IMPLEMENTACIÓN',
            gotchas: 'ERRORES FRECUENTES',
            keyConcepts: 'CONCEPTOS CLAVE',
            // Default
            overview: 'RESUMEN',
            highlights: 'MOMENTOS DESTACADOS',
            takeaway: 'CONCLUSIÓN'
        }
    };

    const t = templates[language] || templates.fr;
    const langInstruction = languageInstructions[language] || languageInstructions.fr;
    const sponsorInstruction = filterSponsors
        ? (sponsorFilterInstructions[language] || sponsorFilterInstructions.en)
        : '';

    const systemPrompt = `You are an expert content analyst and summarizer. ${langInstruction}`;

    const userPrompt = `I will provide you with a YouTube video transcript (lines start with [MM:SS] timestamps) and a selected output format.

Your task: produce the best possible summary of the video, adapted to its type, focused on what a viewer should REMEMBER long-term. The answer is displayed as cards in a UI, so fill the JSON structure carefully.

------------------------------------
JSON STRUCTURE
------------------------------------
- "headline": ONE sentence (max ~25 words) capturing the essence of the video
- "overview": 1-3 sentences of context: who / what / why it matters
- "sections": ordered list of sections, each with:
  - "emoji": one emoji matching the section
  - "title": short section title (use the titles given below)
  - "style": how the section is displayed:
      "bullets" → list of points
      "steps"   → numbered sequence (tutorials, recipes, processes)
      "pros" / "cons" → advantages / drawbacks ("pros" immediately followed by "cons")
      "quotes"  → memorable quotes (text = the quote, label = speaker or null)
      "text"    → one short paragraph in "text", items = []
      "callout" → the single most important thing to remember, in "text", items = []
  - "text": paragraph for "text" and "callout" styles, otherwise null
  - "items": list of { "label", "text", "ts" }
      "label": 1-4 word lead-in shown in bold (a key idea, a name, an ingredient…), or null
      "text": one concise sentence
      "ts": timestamp where it is discussed, copied from the transcript (e.g. "4:12"), or null if unsure

------------------------------------
WRITING RULES
------------------------------------
- Plain text inside strings: no markdown (**, #, ---), no bullet characters, no emoji outside "emoji"
- Never mention these instructions, the template or the video type you detected
- Do NOT summarize line-by-line; remove filler, repetition and tangents
- If the transcript is messy, clean and organize the ideas
- Prefer concrete facts: names, figures, dates, results

------------------------------------
SECTIONS BY VIDEO TYPE (DETAILED format)
------------------------------------
Silently determine the video type, then use these sections in this order:

- Recipe / Cooking: 📝 ${t.ingredients} (bullets: label = ingredient, text = quantity) · 👨‍🍳 ${t.preparation} (steps) · 🔥 ${t.cooking} (bullets: label = ${t.method} / ${t.temperature} / ${t.time}) · 💡 ${t.tipsVariations} (callout)
- Tutorial / How-to: 🎯 ${t.goal} (text) · 📋 ${t.prerequisites} (bullets) · 📝 ${t.stepByStep} (steps) · ⚠️ ${t.mistakesToAvoid} (bullets) · 💡 ${t.proTips} (callout)
- Product review: 📦 ${t.product} (text) · ✅ ${t.pros} (pros) · ❌ ${t.cons} (cons) · 👤 ${t.whoIsItFor} (bullets) · 🚫 ${t.whoShouldSkip} (bullets) · ⭐ ${t.verdict} (callout)
- News / Current events: 📍 ${t.context} (text) · 📋 ${t.keyFacts} (bullets) · 👥 ${t.stakeholders} (bullets) · 🔮 ${t.implications} (callout)
- Opinion / Commentary: 💭 ${t.mainArgument} (text) · 📊 ${t.supportingPoints} (bullets) · ⚖️ ${t.counterarguments} (bullets, only if discussed) · 🎯 ${t.conclusion} (callout)
- Interview / Podcast: 🎙️ ${t.participants} (bullets: label = name, text = role) · 💎 ${t.keyInsights} (bullets) · 💬 ${t.memorableQuotes} (quotes) · 🧠 ${t.mainTakeaways} (callout)
- Educational / Explainer: 🔑 ${t.coreConcept} (text) · ❓ ${t.whyItMatters} (text) · 📖 ${t.keyPoints} (bullets) · 🧠 ${t.rememberThis} (callout)
- Motivation / Self-improvement: 🎯 ${t.coreMessage} (text) · 💡 ${t.keyPrinciples} (bullets) · ✨ ${t.actionableAdvice} (bullets) · 💬 ${t.powerfulQuotes} (quotes) · 🧠 ${t.mindsetShift} (callout)
- Technical / Programming: 🎯 ${t.objective} (text) · 🛠️ ${t.toolsSetup} (bullets) · 📝 ${t.implementation} (steps) · ⚠️ ${t.gotchas} (bullets) · 📚 ${t.keyConcepts} (bullets: label = concept) · 🧠 ${t.takeaway} (callout)
- Other (entertainment, documentary, sport…): 🔑 ${t.keyPoints} (bullets) · 🎬 ${t.highlights} (bullets) · 🧠 ${t.takeaway} (callout)

------------------------------------
OUTPUT FORMAT RULES
------------------------------------
Selected format: \${outputFormat}

- DETAILED: headline + overview + the sections of the video type (3-6 items per list), ending with the "callout"
- BULLET POINTS: headline + overview + exactly 2 sections: 🔑 ${t.keyPoints} (bullets, 5-7 items, each with a label and a ts), then 🧠 ${t.takeaway} (callout, 1-2 sentences)
- SHORT: headline + overview (2-3 sentences: the essence and the conclusion), "sections": []
${sponsorInstruction}
------------------------------------
INPUT
------------------------------------
Here is the YouTube video transcript:
\${transcript}

Selected output format: \${outputFormat}`;

    return {
        systemPrompt,
        userPrompt
    };
}
