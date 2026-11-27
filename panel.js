/* ============================================================================
 * Gistify Panel — inline summary + per-claim fact-check UI
 * Vanilla DOM, scoped under .gistify-root (see panel.css)
 *
 * Public API (window.GistifyPanel):
 *   .mount()                              -> ensure host node exists between title and description
 *   .showIdle()                           -> idle state with length picker + CTA
 *   .showLoading(msg?)                    -> shimmer skeletons + status line
 *   .showStreaming(text)                  -> partial paragraph w/ blinking caret
 *   .showResult({ summary, summaryData, claims, quotes, category, lengthLabel })
 *   .showError(msg)
 *   .close()
 *
 * Wiring is done in content.js — this file only renders + emits events.
 * Events on window: 'gistify:summarize' { length }, 'gistify:regenerate', 'gistify:translate',
 *                   'gistify:save', 'gistify:copy', 'gistify:fact-check' { claimId | 'all' },
 *                   'gistify:seek' { seconds }
 * ========================================================================= */

(function () {
  if (window.GistifyPanel) return;

  const ICONS = {
    sparkle: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 2l1.5 5L18 8.5 13.5 10 12 15l-1.5-5L6 8.5 10.5 7zM18 14l.9 2.1L21 17l-2.1.9L18 20l-.9-2.1L15 17l2.1-.9zM5 15l.7 1.6L7.3 17.3 5.7 18l-.7 1.6L4.3 18l-1.6-.7L4.3 16.6z"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    warn: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>',
    cross: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    question: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01"/></svg>',
    spinner: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
    quote: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M3 17h3l2-4V7H2v6h3zM13 17h3l2-4V7h-6v6h3z"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
    save: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"/></svg>',
    translate: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg>',
    regen: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>',
    settings: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 3v2m0 14v2M3 12h2m14 0h2m-2.6-6.4l-1.4 1.4M7 17l-1.4 1.4m0-12.8L7 7m10 10l1.4 1.4"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v.01M12 11v6"/></svg>',
    eye: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    extension: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M5 8h4V4h6v4h4v6h-4v6H9v-6H5V8z"/></svg>',
    external: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11A8 8 0 005 6.5M4 13a8 8 0 0015 4.5M4 4v4h4M20 20v-4h-4"/></svg>'
  };

  const VERDICTS = {
    verified:   { label: 'Verified',    icon: ICONS.check },
    disputed:   { label: 'Disputed',    icon: ICONS.warn },
    false:      { label: 'Inaccurate',  icon: ICONS.cross },
    unverified: { label: 'Unverified',  icon: ICONS.question },
    pending:    { label: 'Checking…',   icon: ICONS.spinner },
    idle:       { label: 'Fact-check',  icon: ICONS.sparkle }
  };

  // ---------- helpers --------------------------------------------------------
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.startsWith('on') && typeof attrs[k] === 'function') node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        else if (k.startsWith('data-')) node.setAttribute(k, attrs[k]);
        else node[k] = attrs[k];
      }
    }
    for (const c of children) {
      if (c == null || c === false) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }
  function fire(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })); }
  function fmtTs(s) {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}` : `${m}:${String(sec).padStart(2,'0')}`;
  }
  function tsToSec(t) {
    if (typeof t === 'number') return t;
    if (!t) return 0;
    const parts = String(t).replace(/[\[\]]/g, '').trim().split(':').map(n => parseInt(n, 10));
    if (parts.some(isNaN)) return 0;
    if (parts.length === 3) return parts[0]*3600 + parts[1]*60 + parts[2];
    if (parts.length === 2) return parts[0]*60 + parts[1];
    return parts[0] || 0;
  }
  function seekVideo(seconds) {
    const v = document.querySelector('video');
    if (v) { v.currentTime = seconds; v.play && v.play().catch(()=>{}); }
    fire('gistify:seek', { seconds });
  }

  // ---------- root + state ---------------------------------------------------
  let root = null, panel = null, currentLength = 'normal', currentTheme = 'dark';

  function ensureRoot() {
    if (root && document.body.contains(root)) return root;
    // Mount inside ytd-watch-metadata, before #bottom-row (description) and after #above-the-fold (title + channel)
    let mount = document.getElementById('gistify-mount');
    if (!mount) {
      mount = document.createElement('div');
      mount.id = 'gistify-mount';
      const bottomRow = document.querySelector('ytd-watch-metadata #bottom-row');
      if (!bottomRow || !bottomRow.parentNode) return null;
      bottomRow.parentNode.insertBefore(mount, bottomRow);
    }
    root = el('div', { class: 'gistify-root', 'data-theme': currentTheme });
    panel = el('div', { class: 'gistify-panel' });
    root.appendChild(panel);
    mount.innerHTML = '';
    mount.appendChild(root);
    return root;
  }

  function setHead(category) {
    return el('div', { class: 'gistify-head' },
      el('div', { class: 'gistify-brand' },
        el('div', { class: 'gistify-logo', html: ICONS.sparkle }),
        el('span', { class: 'gistify-name' }, 'Gistify'),
        category ? el('span', { class: 'gistify-tag' }, category) : null
      ),
      el('div', { class: 'gistify-head-actions' },
        el('button', { class: 'gistify-icon-btn', title: 'Settings', html: ICONS.settings, onclick: () => openSettings() }),
        el('button', { class: 'gistify-icon-btn', title: 'Close', html: ICONS.close, onclick: () => api.close() })
      )
    );
  }

  // ---------- Settings i18n -------------------------------------------------
  const SET_T = {
    en: {
      title: 'Gistify settings', close: 'Close', done: 'Done',
      tabApi: 'API key', tabSummary: 'Summaries', tabPrivacy: 'Privacy & data', tabAbout: 'About',
      footSync: 'Settings sync to your Chrome account.',
      apiKeyTitle: 'Claude API key',
      apiKeyHint: "Generate a key at platform.claude.com. It's stored locally in your browser and never sent to anyone but Anthropic.",
      keySaved: 'Key saved', keyUnsaved: 'Unsaved changes', keyInvalid: 'Invalid format (must start with sk-ant-)',
      saveKey: 'Save key', removeKey: 'Remove', getKey: 'Get a Claude API key',
      summaryLangTitle: 'Summary language', summaryLangHint: 'Language used for the generated summary.',
      uiLangTitle: 'Interface language',
      playbackTitle: 'Playback',
      skipSponsors: 'Auto-skip sponsors', skipSponsorsDesc: 'Automatically jump past sponsored segments while watching.',
      dataTitle: 'Data', dataHint: 'Gistify stores nothing on its own servers. Settings live in your Chrome account; transcripts and summaries stay on this device.',
      apiKeyLabel: 'API key', configured: 'Configured', notSet: 'Not set', clear: 'Clear',
      resetLabel: 'Reset all settings', resetDesc: 'Wipe API key, language and playback preferences.', reset: 'Reset',
      aboutNote: 'Gistify analyzes YouTube transcripts and generates inline summaries with per-claim fact-checking. It runs entirely in your browser using your own Claude API key.',
    },
    fr: {
      title: 'Paramètres Gistify', close: 'Fermer', done: 'Terminer',
      tabApi: 'Clé API', tabSummary: 'Résumés', tabPrivacy: 'Confidentialité', tabAbout: 'À propos',
      footSync: 'Les paramètres sont synchronisés avec votre compte Chrome.',
      apiKeyTitle: 'Clé API Claude',
      apiKeyHint: "Générez une clé sur platform.claude.com. Elle est stockée localement dans votre navigateur et n'est jamais envoyée à personne d'autre qu'Anthropic.",
      keySaved: 'Clé enregistrée', keyUnsaved: 'Modifications non sauvegardées', keyInvalid: 'Format invalide (doit commencer par sk-ant-)',
      saveKey: 'Enregistrer', removeKey: 'Supprimer', getKey: 'Obtenir une clé API Claude',
      summaryLangTitle: 'Langue des résumés', summaryLangHint: 'Langue utilisée pour les résumés générés.',
      uiLangTitle: "Langue de l'interface",
      playbackTitle: 'Lecture',
      skipSponsors: 'Ignorer les sponsors', skipSponsorsDesc: 'Passer automatiquement les segments sponsorisés.',
      dataTitle: 'Données', dataHint: "Gistify ne stocke rien sur ses propres serveurs. Les paramètres sont dans votre compte Chrome ; les transcriptions et résumés restent sur cet appareil.",
      apiKeyLabel: 'Clé API', configured: 'Configurée', notSet: 'Non définie', clear: 'Effacer',
      resetLabel: 'Réinitialiser', resetDesc: 'Supprimer la clé API, la langue et les préférences de lecture.', reset: 'Réinitialiser',
      aboutNote: "Gistify analyse les transcriptions YouTube et génère des résumés avec vérification des faits. Il fonctionne entièrement dans votre navigateur avec votre propre clé API Claude.",
    },
    es: {
      title: 'Ajustes de Gistify', close: 'Cerrar', done: 'Listo',
      tabApi: 'Clave API', tabSummary: 'Resúmenes', tabPrivacy: 'Privacidad', tabAbout: 'Acerca de',
      footSync: 'Los ajustes se sincronizan con tu cuenta de Chrome.',
      apiKeyTitle: 'Clave API de Claude',
      apiKeyHint: 'Genera una clave en platform.claude.com. Se almacena localmente en tu navegador y nunca se envía a nadie más que a Anthropic.',
      keySaved: 'Clave guardada', keyUnsaved: 'Cambios sin guardar', keyInvalid: 'Formato inválido (debe empezar por sk-ant-)',
      saveKey: 'Guardar clave', removeKey: 'Eliminar', getKey: 'Obtener una clave API de Claude',
      summaryLangTitle: 'Idioma de los resúmenes', summaryLangHint: 'Idioma utilizado para los resúmenes generados.',
      uiLangTitle: 'Idioma de la interfaz',
      playbackTitle: 'Reproducción',
      skipSponsors: 'Omitir patrocinadores', skipSponsorsDesc: 'Saltar automáticamente los segmentos patrocinados.',
      dataTitle: 'Datos', dataHint: 'Gistify no almacena nada en sus propios servidores. Los ajustes están en tu cuenta de Chrome; las transcripciones y resúmenes permanecen en este dispositivo.',
      apiKeyLabel: 'Clave API', configured: 'Configurada', notSet: 'No definida', clear: 'Borrar',
      resetLabel: 'Restablecer ajustes', resetDesc: 'Eliminar la clave API, el idioma y las preferencias de reproducción.', reset: 'Restablecer',
      aboutNote: 'Gistify analiza transcripciones de YouTube y genera resúmenes con verificación de hechos. Funciona completamente en tu navegador con tu propia clave API de Claude.',
    },
    de: {
      title: 'Gistify-Einstellungen', close: 'Schließen', done: 'Fertig',
      tabApi: 'API-Schlüssel', tabSummary: 'Zusammenfassungen', tabPrivacy: 'Datenschutz', tabAbout: 'Über',
      footSync: 'Einstellungen werden mit Ihrem Chrome-Konto synchronisiert.',
      apiKeyTitle: 'Claude API-Schlüssel',
      apiKeyHint: 'Erstellen Sie einen Schlüssel auf platform.claude.com. Er wird lokal in Ihrem Browser gespeichert und nie an jemand anderen als Anthropic gesendet.',
      keySaved: 'Schlüssel gespeichert', keyUnsaved: 'Nicht gespeicherte Änderungen', keyInvalid: 'Ungültiges Format (muss mit sk-ant- beginnen)',
      saveKey: 'Schlüssel speichern', removeKey: 'Entfernen', getKey: 'Einen Claude API-Schlüssel erhalten',
      summaryLangTitle: 'Zusammenfassungssprache', summaryLangHint: 'Sprache für die generierten Zusammenfassungen.',
      uiLangTitle: 'Oberflächensprache',
      playbackTitle: 'Wiedergabe',
      skipSponsors: 'Sponsoren überspringen', skipSponsorsDesc: 'Gesponserte Segmente automatisch überspringen.',
      dataTitle: 'Daten', dataHint: 'Gistify speichert nichts auf eigenen Servern. Einstellungen liegen in Ihrem Chrome-Konto; Transkripte und Zusammenfassungen bleiben auf diesem Gerät.',
      apiKeyLabel: 'API-Schlüssel', configured: 'Konfiguriert', notSet: 'Nicht gesetzt', clear: 'Löschen',
      resetLabel: 'Einstellungen zurücksetzen', resetDesc: 'API-Schlüssel, Sprache und Wiedergabepräferenzen löschen.', reset: 'Zurücksetzen',
      aboutNote: 'Gistify analysiert YouTube-Transkripte und generiert inline Zusammenfassungen mit Faktenprüfung. Es läuft vollständig in Ihrem Browser mit Ihrem eigenen Claude API-Schlüssel.',
    },
  };

  // ---------- Settings modal ------------------------------------------------
  let settingsOverlay = null;

  function openSettings() {
    if (settingsOverlay) return;
    const storage = (window.chrome && chrome.storage && chrome.storage.sync) ? chrome.storage.sync : null;

    // Defaults; will be overwritten by storage on load
    let state = {
      anthropicApiKey: '',
      summaryLanguage: 'fr',
      uiLanguage: 'en',
      filterSponsors: true,
    };
    let keyTouched = false;
    let activeTab = 'api';

    settingsOverlay = el('div', { class: 'gistify-set-overlay', 'data-theme': currentTheme, onclick: closeSettings });
    const modal = el('div', { class: 'gistify-set-modal', onclick: (e) => e.stopPropagation() });
    settingsOverlay.appendChild(modal);
    document.body.appendChild(settingsOverlay);

    function render() {
      const t = SET_T[state.uiLanguage] || SET_T.en;
      modal.innerHTML = '';

      // Header
      modal.appendChild(el('header', { class: 'gistify-set-head' },
        el('div', { class: 'gistify-set-title-wrap' },
          el('span', { class: 'gistify-set-title-icon', html: ICONS.settings }),
          el('h2', { class: 'gistify-set-title' }, t.title)
        ),
        el('button', {
          class: 'gistify-set-close', title: t.close, html: ICONS.close,
          onclick: closeSettings
        })
      ));

      // Body (sidebar + panel)
      const body = el('div', { class: 'gistify-set-body' });

      // Sidebar tabs
      const nav = el('nav', { class: 'gistify-set-nav' });
      [
        { v: 'api',     l: t.tabApi,     icon: ICONS.sparkle },
        { v: 'summary', l: t.tabSummary, icon: ICONS.extension },
        { v: 'privacy', l: t.tabPrivacy, icon: ICONS.info },
        { v: 'about',   l: t.tabAbout,   icon: ICONS.question },
      ].forEach(tab => {
        nav.appendChild(el('button', {
          class: 'gistify-set-nav-item' + (activeTab === tab.v ? ' on' : ''),
          html: tab.icon + '<span>' + tab.l + '</span>',
          onclick: () => { activeTab = tab.v; render(); }
        }));
      });
      body.appendChild(nav);

      // Panel
      const panelEl = el('div', { class: 'gistify-set-panel' });
      if (activeTab === 'api') panelEl.appendChild(renderApiTab(t));
      if (activeTab === 'summary') panelEl.appendChild(renderSummaryTab(t));
      if (activeTab === 'privacy') panelEl.appendChild(renderPrivacyTab(t));
      if (activeTab === 'about') panelEl.appendChild(renderAboutTab(t));
      body.appendChild(panelEl);

      modal.appendChild(body);

      // Footer
      modal.appendChild(el('footer', { class: 'gistify-set-foot' },
        el('span', { class: 'gistify-set-foot-l', html: ICONS.info + '<span>' + t.footSync + '</span>' }),
        el('div', { class: 'gistify-set-foot-actions' },
          el('button', { class: 'gistify-set-btn ghost', onclick: closeSettings }, t.done)
        )
      ));
    }

    function renderApiTab(t) {
      const wrap = el('div', { class: 'gistify-set-groups' });

      const keyStatus = state.anthropicApiKey
        ? (keyTouched ? 'unsaved' : 'saved')
        : (keyTouched ? 'unsaved' : 'empty');

      const keyInput = el('input', {
        type: 'password',
        placeholder: 'sk-ant-…',
        value: state.anthropicApiKey || '',
        spellcheck: false,
        autocomplete: 'off',
        oninput: (e) => { state.anthropicApiKey = e.target.value.trim(); keyTouched = true; updateKeyStatus(); }
      });

      const eyeBtn = el('button', {
        class: 'gistify-set-key-eye', title: 'Show key', html: ICONS.eye,
        onclick: (e) => {
          e.preventDefault();
          keyInput.type = keyInput.type === 'password' ? 'text' : 'password';
        }
      });

      const statusEl = el('span', { class: 'gistify-set-key-status status-' + keyStatus });

      function updateKeyStatus() {
        const s = state.anthropicApiKey
          ? (keyTouched ? 'unsaved' : 'saved')
          : (keyTouched ? 'unsaved' : 'empty');
        statusEl.className = 'gistify-set-key-status status-' + s;
        statusEl.innerHTML =
          s === 'saved'   ? ICONS.check + '<span>' + t.keySaved + '</span>' :
          s === 'unsaved' ? ICONS.info  + '<span>' + t.keyUnsaved + '</span>' :
          s === 'invalid' ? ICONS.warn  + '<span>' + t.keyInvalid + '</span>' :
          '';
        saveBtn.disabled = !state.anthropicApiKey || !keyTouched;
        removeBtn.style.display = state.anthropicApiKey || keyInput.value ? '' : 'none';
      }

      const saveBtn = el('button', {
        class: 'gistify-set-btn primary',
        html: ICONS.save + '<span>' + t.saveKey + '</span>',
        onclick: () => {
          if (!state.anthropicApiKey) { return; }
          if (!state.anthropicApiKey.startsWith('sk-ant-')) {
            statusEl.className = 'gistify-set-key-status status-invalid';
            statusEl.innerHTML = ICONS.warn + '<span>' + t.keyInvalid + '</span>';
            return;
          }
          if (storage) storage.set({ anthropicApiKey: state.anthropicApiKey });
          keyTouched = false;
          updateKeyStatus();
        }
      });

      const removeBtn = el('button', {
        class: 'gistify-set-btn danger ghost',
        html: ICONS.cross + '<span>' + t.removeKey + '</span>',
        onclick: () => {
          state.anthropicApiKey = '';
          keyInput.value = '';
          keyTouched = true;
          if (storage) storage.remove('anthropicApiKey');
          updateKeyStatus();
        }
      });

      wrap.appendChild(el('section', { class: 'gistify-set-group' },
        el('header', { class: 'gistify-set-group-head' },
          el('h3', { class: 'gistify-set-group-title' }, t.apiKeyTitle),
          el('p', { class: 'gistify-set-group-hint' }, t.apiKeyHint)
        ),
        el('div', { class: 'gistify-set-group-body' },
          el('div', { class: 'gistify-set-key' },
            el('span', { class: 'gistify-set-key-prefix', html: ICONS.sparkle }),
            keyInput,
            eyeBtn
          ),
          el('div', { class: 'gistify-set-key-actions' },
            saveBtn, removeBtn, statusEl
          )
        )
      ));

      wrap.appendChild(el('section', { class: 'gistify-set-group' },
        el('a', {
          class: 'gistify-set-link',
          href: 'https://platform.claude.com/settings/keys',
          target: '_blank', rel: 'noopener',
          html: ICONS.external + '<span>' + t.getKey + '</span>'
        })
      ));

      setTimeout(updateKeyStatus, 0);
      return wrap;
    }

    function renderSummaryTab(t) {
      const wrap = el('div', { class: 'gistify-set-groups' });

      const sumSelect = el('select', { class: 'gistify-set-select',
        onchange: (e) => {
          state.summaryLanguage = e.target.value;
          if (storage) storage.set({ summaryLanguage: state.summaryLanguage });
        }
      });
      [{ v: 'fr', l: 'Français' }, { v: 'en', l: 'English' }, { v: 'es', l: 'Español' }, { v: 'de', l: 'Deutsch' }]
        .forEach(o => {
          const opt = document.createElement('option');
          opt.value = o.v; opt.textContent = o.l;
          if (state.summaryLanguage === o.v) opt.selected = true;
          sumSelect.appendChild(opt);
        });

      wrap.appendChild(el('section', { class: 'gistify-set-group' },
        el('header', { class: 'gistify-set-group-head' },
          el('h3', { class: 'gistify-set-group-title' }, t.summaryLangTitle),
          el('p', { class: 'gistify-set-group-hint' }, t.summaryLangHint)
        ),
        el('div', { class: 'gistify-set-group-body' }, sumSelect)
      ));

      const uiSelect = el('select', { class: 'gistify-set-select',
        onchange: (e) => {
          state.uiLanguage = e.target.value;
          if (storage) storage.set({ uiLanguage: state.uiLanguage });
          render(); // re-render immediately with new language
        }
      });
      [{ v: 'en', l: 'English' }, { v: 'fr', l: 'Français' }, { v: 'es', l: 'Español' }, { v: 'de', l: 'Deutsch' }]
        .forEach(o => {
          const opt = document.createElement('option');
          opt.value = o.v; opt.textContent = o.l;
          if (state.uiLanguage === o.v) opt.selected = true;
          uiSelect.appendChild(opt);
        });

      wrap.appendChild(el('section', { class: 'gistify-set-group' },
        el('header', { class: 'gistify-set-group-head' },
          el('h3', { class: 'gistify-set-group-title' }, t.uiLangTitle)
        ),
        el('div', { class: 'gistify-set-group-body' }, uiSelect)
      ));

      wrap.appendChild(el('section', { class: 'gistify-set-group' },
        el('header', { class: 'gistify-set-group-head' },
          el('h3', { class: 'gistify-set-group-title' }, t.playbackTitle)
        ),
        el('div', { class: 'gistify-set-group-body' },
          renderToggle(
            t.skipSponsors,
            t.skipSponsorsDesc,
            state.filterSponsors,
            (v) => { state.filterSponsors = v; if (storage) storage.set({ filterSponsors: v }); }
          )
        )
      ));

      return wrap;
    }

    function renderPrivacyTab(t) {
      const wrap = el('div', { class: 'gistify-set-groups' });

      wrap.appendChild(el('section', { class: 'gistify-set-group' },
        el('header', { class: 'gistify-set-group-head' },
          el('h3', { class: 'gistify-set-group-title' }, t.dataTitle),
          el('p', { class: 'gistify-set-group-hint' }, t.dataHint)
        ),
        el('div', { class: 'gistify-set-group-body' },
          el('div', { class: 'gistify-set-data-row' },
            el('div', null,
              el('p', { class: 'gistify-set-data-l' }, t.apiKeyLabel),
              el('p', { class: 'gistify-set-data-s' }, state.anthropicApiKey ? t.configured : t.notSet)
            ),
            el('button', {
              class: 'gistify-set-btn ghost danger',
              html: ICONS.cross + '<span>' + t.clear + '</span>',
              onclick: () => {
                state.anthropicApiKey = '';
                if (storage) storage.remove('anthropicApiKey');
                render();
              }
            })
          ),
          el('div', { class: 'gistify-set-data-row' },
            el('div', null,
              el('p', { class: 'gistify-set-data-l danger' }, t.resetLabel),
              el('p', { class: 'gistify-set-data-s' }, t.resetDesc)
            ),
            el('button', {
              class: 'gistify-set-btn ghost danger',
              html: ICONS.refresh + '<span>' + t.reset + '</span>',
              onclick: () => {
                if (storage) storage.clear();
                state = { anthropicApiKey: '', summaryLanguage: 'fr', uiLanguage: 'en', filterSponsors: true };
                keyTouched = false;
                render();
              }
            })
          )
        )
      ));

      return wrap;
    }

    function renderAboutTab(t) {
      const wrap = el('div', { class: 'gistify-set-groups' });
      wrap.appendChild(el('section', { class: 'gistify-set-group' },
        el('div', { class: 'gistify-set-about-head' },
          el('span', { class: 'gistify-logo gistify-set-about-logo', html: ICONS.sparkle }),
          el('div', null,
            el('p', { class: 'gistify-set-about-name' }, 'Gistify'),
            el('p', { class: 'gistify-set-about-ver' }, 'YouTube Transcript Downloader · v1.1.0')
          )
        ),
        el('p', { class: 'gistify-set-about-note' }, t.aboutNote)
      ));
      return wrap;
    }

    function renderToggle(label, desc, value, onChange) {
      const sw = el('span', {
        class: 'gistify-set-switch' + (value ? ' on' : ''),
        role: 'switch',
        'aria-checked': value ? 'true' : 'false',
        onclick: () => {
          value = !value;
          sw.classList.toggle('on', value);
          sw.setAttribute('aria-checked', value ? 'true' : 'false');
          onChange(value);
        }
      }, el('span', { class: 'gistify-set-switch-knob' }));

      return el('label', { class: 'gistify-set-toggle' },
        el('span', { class: 'gistify-set-toggle-text' },
          el('span', { class: 'gistify-set-toggle-l' }, label),
          desc ? el('span', { class: 'gistify-set-toggle-d' }, desc) : null
        ),
        sw
      );
    }

    // Esc to close
    const onKey = (e) => { if (e.key === 'Escape') closeSettings(); };
    window.addEventListener('keydown', onKey);
    settingsOverlay._onKey = onKey;

    // Load from chrome.storage
    if (storage) {
      storage.get(['anthropicApiKey', 'summaryLanguage', 'uiLanguage', 'filterSponsors'], (result) => {
        if (result.anthropicApiKey != null) state.anthropicApiKey = result.anthropicApiKey;
        if (result.summaryLanguage) state.summaryLanguage = result.summaryLanguage;
        if (result.uiLanguage) state.uiLanguage = result.uiLanguage;
        if (typeof result.filterSponsors === 'boolean') state.filterSponsors = result.filterSponsors;
        render();
      });
    } else {
      render();
    }
  }

  function closeSettings() {
    if (!settingsOverlay) return;
    if (settingsOverlay._onKey) window.removeEventListener('keydown', settingsOverlay._onKey);
    settingsOverlay.remove();
    settingsOverlay = null;
  }

  // ---------- states ---------------------------------------------------------
  function renderIdle() {
    ensureRoot();
    panel.setAttribute('data-state', 'idle');
    panel.innerHTML = '';
    panel.appendChild(setHead());

    const lengthBtn = (id, label) => el('button', {
      class: 'gistify-len' + (currentLength === id ? ' on' : ''),
      onclick: (e) => {
        currentLength = id;
        panel.querySelectorAll('.gistify-len').forEach(b => b.classList.remove('on'));
        e.currentTarget.classList.add('on');
      }
    }, label);

    panel.appendChild(el('div', { class: 'gistify-idle' },
      el('div', { class: 'gistify-idle-text' },
        el('h3', { class: 'gistify-idle-title' }, 'Generate a video summary'),
        el('p', { class: 'gistify-idle-sub' }, 'Gistify analyzes the transcript and pulls out key points, quotes and verifiable claims.')
      ),
      el('div', { class: 'gistify-cta-row' },
        el('button', {
          class: 'gistify-cta',
          html: ICONS.sparkle + '<span>Summarize video</span>',
          onclick: () => fire('gistify:summarize', { length: currentLength })
        }),
        el('div', { class: 'gistify-len-pick' },
          lengthBtn('tldr', 'TL;DR'),
          lengthBtn('normal', 'Normal'),
          lengthBtn('detailed', 'Detailed')
        )
      )
    ));
  }

  function renderLoading(statusMsg) {
    ensureRoot();
    panel.setAttribute('data-state', 'loading');
    panel.innerHTML = '';
    panel.appendChild(setHead());
    panel.appendChild(el('div', { class: 'gistify-loading' },
      el('div', { class: 'gistify-load-stripe' }, el('span', { class: 'gistify-stripe-fill' })),
      el('div', { class: 'gistify-load-rows' },
        el('span', { class: 'gistify-skel', style: 'width: 92%' }),
        el('span', { class: 'gistify-skel', style: 'width: 78%' }),
        el('span', { class: 'gistify-skel', style: 'width: 88%' }),
        el('span', { class: 'gistify-skel', style: 'width: 60%' })
      ),
      el('div', { class: 'gistify-load-foot' },
        el('span', { class: 'gistify-spinner' }),
        el('span', { class: 'gistify-load-status' }, statusMsg || 'Reading transcript…')
      )
    ));
  }

  function renderStreaming(text) {
    ensureRoot();
    if (panel.getAttribute('data-state') !== 'streaming') {
      panel.setAttribute('data-state', 'streaming');
      panel.innerHTML = '';
      panel.appendChild(setHead());
      const body = el('div', { class: 'gistify-loading' },
        el('div', { class: 'gistify-load-stripe' }, el('span', { class: 'gistify-stripe-fill' })),
        el('p', { class: 'gistify-stream' },
          el('span', { class: 'gistify-stream-text' }, text || ''),
          el('span', { class: 'gistify-caret' })
        ),
        el('div', { class: 'gistify-load-foot' },
          el('span', { class: 'gistify-spinner' }),
          el('span', { class: 'gistify-load-status' }, 'Generating summary…')
        )
      );
      panel.appendChild(body);
    } else {
      const t = panel.querySelector('.gistify-stream-text');
      if (t) t.textContent = text || '';
    }
  }

  // ---------- summary rendering ---------------------------------------------
  // summaryData: { headline, overview, sections: [{ emoji, title, style, text, items: [{ label, text, ts }] }] }
  // style ∈ bullets | steps | pros | cons | quotes | text | callout

  // Inline **bold** → <strong>, built with DOM nodes (never innerHTML → XSS-safe)
  function richText(str) {
    const frag = document.createDocumentFragment();
    String(str || '').split(/(\*\*[^*]+\*\*)/g).forEach(part => {
      if (!part) return;
      const m = part.match(/^\*\*([^*]+)\*\*$/);
      frag.appendChild(m ? el('strong', null, m[1]) : document.createTextNode(part));
    });
    return frag;
  }

  function tsChip(ts) {
    if (ts == null || ts === '') return null;
    const sec = tsToSec(ts);
    return el('button', {
      class: 'gistify-sum-ts', title: 'Jump to ' + fmtTs(sec),
      html: ICONS.play + '<span>' + fmtTs(sec) + '</span>',
      onclick: () => seekVideo(sec)
    });
  }

  function sumMarker(style) {
    if (style === 'pros') return el('span', { class: 'gistify-sum-mark ok', html: ICONS.check });
    if (style === 'cons') return el('span', { class: 'gistify-sum-mark bad', html: ICONS.cross });
    return el('span', { class: 'gistify-sum-mark dot' });
  }

  function renderSumItems(style, items) {
    if (!items || !items.length) return null;
    if (style === 'steps') {
      return el('ol', { class: 'gistify-sum-steps' }, ...items.map((it, i) =>
        el('li', { class: 'gistify-sum-step' },
          el('span', { class: 'gistify-sum-step-n' }, String(i + 1)),
          el('div', { class: 'gistify-sum-step-body' },
            it.label ? el('p', { class: 'gistify-sum-step-title' }, richText(it.label)) : null,
            it.text ? el('p', { class: 'gistify-sum-step-text' }, richText(it.text)) : null
          ),
          tsChip(it.ts)
        )));
    }
    if (style === 'quotes') {
      return el('div', { class: 'gistify-sum-quotes' }, ...items.map(it =>
        el('figure', { class: 'gistify-sum-quote' },
          el('blockquote', null, '“' + String(it.text || '').replace(/^["“«]\s*|\s*["”»]$/g, '') + '”'),
          el('figcaption', null,
            it.label ? el('span', null, it.label) : null,
            tsChip(it.ts)
          )
        )));
    }
    return el('ul', { class: 'gistify-sum-list' }, ...items.map(it =>
      el('li', { class: 'gistify-sum-item' },
        sumMarker(style),
        el('span', { class: 'gistify-sum-item-body' },
          it.label ? el('span', { class: 'gistify-sum-label' }, richText(it.label)) : null,
          richText(it.text)
        ),
        tsChip(it.ts)
      )));
  }

  function renderSumSection(s) {
    if (s.style === 'callout') {
      return el('aside', { class: 'gistify-sum-callout' },
        el('span', { class: 'gistify-sum-callout-ico', html: ICONS.sparkle }),
        el('div', null,
          el('p', { class: 'gistify-sum-callout-title' }, s.title || 'Key takeaway'),
          s.text ? el('p', { class: 'gistify-sum-callout-text' }, richText(s.text)) : null,
          renderSumItems('bullets', s.items)
        )
      );
    }
    return el('section', { class: 'gistify-sum-block', 'data-style': s.style || 'bullets' },
      (s.title || s.emoji) ? el('div', { class: 'gistify-sum-block-head' },
        s.emoji ? el('span', { class: 'gistify-sum-emoji' }, s.emoji) : null,
        el('h5', { class: 'gistify-sum-title' }, s.title || '')
      ) : null,
      s.text ? el('p', { class: 'gistify-sum-text' }, richText(s.text)) : null,
      renderSumItems(s.style, s.items)
    );
  }

  // Fallback: turn a plain-text summary (emoji headers, "•" bullets, **bold**) into the same blocks
  function plainSummaryToData(text) {
    const lead = [], sections = [];
    let cur = null;
    const flush = () => { if (cur && (cur.items.length || cur.text)) sections.push(cur); cur = null; };
    String(text || '').split('\n').map(l => l.trim()).forEach(line => {
      if (!line || /^[•\-*_—–\s]+$/.test(line)) return; // empty lines & separators (---, • --)
      const emojiHead = line.match(/^(\p{Extended_Pictographic}️?)\s*\[?([^\]]{1,60}?)\]?$/u);
      const mdHead = line.match(/^#{1,4}\s+(.+)$/) || line.match(/^\*\*([^*]{1,60})\*\*:?$/);
      if (emojiHead || mdHead) {
        flush();
        cur = { emoji: emojiHead ? emojiHead[1] : '', title: (emojiHead ? emojiHead[2] : mdHead[1]).replace(/\*\*/g, ''), style: 'bullets', text: '', items: [] };
        return;
      }
      const bullet = line.match(/^(?:[•\-*]|\d+[.)])\s+(.+)$/);
      if (bullet) {
        const isStep = /^\d+[.)]/.test(line);
        if (!cur) cur = { emoji: '', title: '', style: 'bullets', text: '', items: [] };
        if (isStep && !cur.items.length) cur.style = 'steps';
        const m = bullet[1].match(/^\*\*([^*]+?)\*\*\s*[:—–-]?\s*(.+)$/);
        cur.items.push(m ? { label: m[1].replace(/:$/, ''), text: m[2], ts: null } : { label: null, text: bullet[1], ts: null });
        return;
      }
      if (cur && cur.items.length) { flush(); cur = { emoji: '', title: '', style: 'text', text: line, items: [] }; }
      else if (cur) cur.text = cur.text ? cur.text + ' ' + line : line;
      else lead.push(line);
    });
    flush();
    return { headline: '', overview: lead.join(' '), sections };
  }

  function renderSummaryBody(data, fallbackText, animate) {
    if (!data || !(data.headline || data.overview || (data.sections || []).length)) {
      data = plainSummaryToData(fallbackText);
    }
    const body = el('div', { class: 'gistify-sum' + (animate ? ' reveal' : '') });
    const nodes = [];
    if (data.headline || data.overview) {
      nodes.push(el('div', { class: 'gistify-sum-lead' },
        data.headline ? el('p', { class: 'gistify-sum-headline' }, richText(data.headline)) : null,
        data.overview ? el('p', { class: 'gistify-sum-overview' }, richText(data.overview)) : null
      ));
    }
    const sections = data.sections || [];
    for (let i = 0; i < sections.length; i++) {
      const s = sections[i], next = sections[i + 1];
      if (s.style === 'pros' && next && next.style === 'cons') {
        nodes.push(el('div', { class: 'gistify-sum-duo' }, renderSumSection(s), renderSumSection(next)));
        i++;
      } else {
        nodes.push(renderSumSection(s));
      }
    }
    nodes.forEach((n, i) => { n.style.setProperty('--i', i); body.appendChild(n); });
    return body;
  }

  // Long summaries are collapsed behind a "Show full summary" toggle (state kept across re-renders)
  let sumKey = null, sumExpanded = false;
  function makeCollapsible(body) {
    requestAnimationFrame(() => {
      if (!body.isConnected || body.scrollHeight < 700) return;
      body.classList.toggle('collapsed', !sumExpanded);
      const label = () => sumExpanded ? 'Show less' : 'Show full summary';
      const btn = el('button', {
        class: 'gistify-sum-more' + (sumExpanded ? ' up' : ''),
        html: '<span>' + label() + '</span>' + ICONS.chevron,
        onclick: () => {
          sumExpanded = !sumExpanded;
          body.classList.toggle('collapsed', !sumExpanded);
          btn.classList.toggle('up', sumExpanded);
          btn.querySelector('span').textContent = label();
        }
      });
      body.after(btn);
    });
  }

  // ---------- result / claims ------------------------------------------------
  // claims: [{ id, text, ts, verdict?, note?, sources?: [{name, domain, date}] }]
  // quotes: [{ text, speaker?, role?, ts? }]
  function renderResult({ summary, summaryData, claims, quotes, category, lengthLabel }) {
    ensureRoot();
    panel.setAttribute('data-state', 'done');
    panel.innerHTML = '';
    panel.appendChild(setHead(category));

    // Summary section (structured: headline, sections, takeaway…)
    const isNewSummary = summary !== sumKey;
    if (isNewSummary) { sumKey = summary; sumExpanded = false; }
    const sumBody = renderSummaryBody(summaryData, summary, isNewSummary);
    panel.appendChild(el('section', { class: 'gistify-section gistify-sum-section' },
      el('div', { class: 'gistify-sec-head' },
        el('h4', { class: 'gistify-sec-title' }, 'Summary',
          lengthLabel ? el('span', { class: 'gistify-sum-len' }, lengthLabel) : null
        ),
        el('div', { class: 'gistify-sec-actions' },
          el('button', { class: 'gistify-mini', html: ICONS.copy + '<span>Copy</span>', onclick: (e) => {
            const btn = e.currentTarget;
            navigator.clipboard.writeText(summary || '').then(() => flash(btn));
            fire('gistify:copy');
          }}),
          el('button', { class: 'gistify-mini', html: ICONS.save + '<span>Save</span>', onclick: () => fire('gistify:save') }),
          el('button', { class: 'gistify-mini', html: ICONS.translate + '<span>Translate</span>', onclick: () => fire('gistify:translate') })
        )
      ),
      sumBody
    ));
    makeCollapsible(sumBody);

    // Claims (only if news/info-style content)
    if (claims && claims.length) {
      const verifiedCount = claims.filter(c => c.verdict === 'verified').length;
      const disputedCount = claims.filter(c => c.verdict === 'disputed').length;
      const falseCount = claims.filter(c => c.verdict === 'false').length;
      const pendingCount = claims.filter(c => !c.verdict || c.verdict === 'idle' || c.verdict === 'pending').length;

      const claimsSection = el('section', { class: 'gistify-section', id: 'gistify-claims-section' },
        el('div', { class: 'gistify-sec-head' },
          el('h4', { class: 'gistify-sec-title' }, 'Verifiable claims',
            el('span', { class: 'gistify-claim-count' }, String(claims.length))
          ),
          el('button', {
            class: 'gistify-fcheck' + (pendingCount === 0 ? ' done' : ''),
            id: 'gistify-fcheck-all',
            html: (pendingCount === 0 ? ICONS.check : ICONS.sparkle) + '<span>' + (pendingCount === 0 ? 'Re-check all' : 'Fact-check all') + '</span>',
            onclick: () => fire('gistify:fact-check', { claimId: 'all' })
          })
        )
      );

      // tally pills (only if some have been checked)
      if (verifiedCount + disputedCount + falseCount > 0) {
        const tally = el('div', { class: 'gistify-tally' });
        if (verifiedCount) tally.appendChild(el('span', { class: 'gistify-tally-pill', html: ICONS.check + ` ${verifiedCount} verified` }));
        if (disputedCount) tally.appendChild(el('span', { class: 'gistify-tally-pill warn', html: ICONS.warn + ` ${disputedCount} disputed` }));
        if (falseCount) tally.appendChild(el('span', { class: 'gistify-tally-pill bad', html: ICONS.cross + ` ${falseCount} inaccurate` }));
        if (pendingCount) tally.appendChild(el('span', { class: 'gistify-tally-pill neutral' }, `${pendingCount} unchecked`));
        claimsSection.appendChild(tally);
      }

      const list = el('div', { class: 'gistify-claims' });
      claims.forEach(c => list.appendChild(renderClaim(c)));
      claimsSection.appendChild(list);
      panel.appendChild(claimsSection);
    }

    // Quotes
    if (quotes && quotes.length) {
      const quotesEl = el('div', { class: 'gistify-quotes' });
      quotes.forEach(q => {
        quotesEl.appendChild(el('figure', { class: 'gistify-quote' },
          el('span', { html: ICONS.quote }),
          el('blockquote', null, '"' + (q.text || '') + '"'),
          el('figcaption', null,
            q.speaker ? el('span', { class: 'gistify-q-speaker' }, q.speaker) : null,
            q.role ? el('span', { class: 'gistify-q-role' }, '— ' + q.role) : null,
            q.ts != null ? el('button', {
              class: 'gistify-q-ts', html: ICONS.play + '<span>' + fmtTs(tsToSec(q.ts)) + '</span>',
              onclick: () => seekVideo(tsToSec(q.ts))
            }) : null
          )
        ));
      });
      panel.appendChild(el('section', { class: 'gistify-section' },
        el('div', { class: 'gistify-sec-head' },
          el('h4', { class: 'gistify-sec-title' }, 'Key quotes',
            el('span', { class: 'gistify-claim-count' }, String(quotes.length))
          )
        ),
        quotesEl
      ));
    }

    // Footer
    panel.appendChild(el('div', { class: 'gistify-foot' },
      el('span', { class: 'gistify-foot-l' }, (typeof CLAUDE_MODEL_LABEL !== 'undefined' ? CLAUDE_MODEL_LABEL : 'Claude') + ' · ' + (lengthLabel || 'Normal')),
      el('div', null,
        el('button', { class: 'gistify-foot-btn', html: ICONS.regen + '<span>Regenerate</span>', onclick: () => fire('gistify:regenerate') })
      )
    ));
  }

  function renderClaim(c) {
    const verdict = c.verdict || 'idle';
    const v = VERDICTS[verdict] || VERDICTS.idle;
    const hasDetail = (c.note && c.note.length) || (c.sources && c.sources.length);
    const expanded = c._expanded || false;

    const claimEl = el('article', { class: 'gistify-claim', 'data-verdict': verdict, 'data-claim-id': c.id });
    const row = el('div', { class: 'gistify-claim-row' });

    if (c.ts != null) {
      row.appendChild(el('button', {
        class: 'gistify-claim-ts',
        html: fmtTs(tsToSec(c.ts)),
        title: 'Jump to ' + fmtTs(tsToSec(c.ts)),
        onclick: () => seekVideo(tsToSec(c.ts))
      }));
    }

    const body = el('div', { class: 'gistify-claim-body' });
    body.appendChild(el('p', { class: 'gistify-claim-text' }, c.text || ''));

    const meta = el('div', { class: 'gistify-claim-meta' });
    meta.appendChild(el('button', {
      class: 'gistify-vrd-pill',
      'data-verdict': verdict,
      html: v.icon + '<span>' + v.label + '</span>',
      disabled: verdict === 'pending',
      onclick: () => {
        if (verdict === 'idle' || verdict === 'unverified') {
          fire('gistify:fact-check', { claimId: c.id });
        } else if (hasDetail) {
          c._expanded = !c._expanded;
          rerenderClaim(c);
        }
      }
    }));

    if (hasDetail && verdict !== 'idle' && verdict !== 'pending') {
      meta.appendChild(el('button', {
        class: 'gistify-claim-toggle',
        html: '<span>' + (expanded ? 'Hide sources' : `${(c.sources||[]).length} source${(c.sources||[]).length===1?'':'s'}`) + '</span><span class="gistify-claim-toggle-chev' + (expanded ? ' up' : '') + '">' + ICONS.chevron + '</span>',
        onclick: () => { c._expanded = !c._expanded; rerenderClaim(c); }
      }));
    }
    body.appendChild(meta);
    row.appendChild(body);
    claimEl.appendChild(row);

    if (expanded && hasDetail) {
      const detail = el('div', { class: 'gistify-claim-detail' });
      if (c.note) detail.appendChild(el('p', { class: 'gistify-claim-note' }, c.note));
      if (c.sources && c.sources.length) {
        const ul = el('ul', { class: 'gistify-claim-sources' });
        c.sources.forEach(s => {
          const href = s.url || (s.domain ? 'https://' + s.domain : null);
          ul.appendChild(el('li', {
            onclick: () => href && window.open(href, '_blank', 'noopener')
          },
            el('span', { class: 'gistify-src-dot' }),
            el('span', { class: 'gistify-src-name' }, s.name || s.domain || 'Source'),
            s.domain ? el('span', { class: 'gistify-src-domain' }, s.domain) : null,
            s.date ? el('span', { class: 'gistify-src-date' }, s.date) : null
          ));
        });
        detail.appendChild(ul);
      } else {
        detail.appendChild(el('p', { class: 'gistify-claim-no-src' }, 'No sources returned.'));
      }
      claimEl.appendChild(detail);
    }
    return claimEl;
  }

  function rerenderClaim(c) {
    const old = panel.querySelector(`.gistify-claim[data-claim-id="${c.id}"]`);
    if (!old) return;
    const fresh = renderClaim(c);
    old.replaceWith(fresh);
  }

  function renderError(msg) {
    ensureRoot();
    panel.setAttribute('data-state', 'error');
    panel.innerHTML = '';
    panel.appendChild(setHead());
    panel.appendChild(el('div', { class: 'gistify-error' }, msg || 'Something went wrong.'));
    panel.appendChild(el('div', { class: 'gistify-foot' },
      el('span', { class: 'gistify-foot-l' }, 'Error'),
      el('button', { class: 'gistify-foot-btn', html: ICONS.regen + '<span>Try again</span>', onclick: () => fire('gistify:regenerate') })
    ));
  }

  function flash(node) {
    if (!node) return;
    node.style.background = 'var(--rcp-accent-soft)';
    setTimeout(() => { node.style.background = ''; }, 600);
  }

  // ---------- public API -----------------------------------------------------
  const api = {
    mount: ensureRoot,
    showIdle: renderIdle,
    showLoading: renderLoading,
    showStreaming: renderStreaming,
    showResult: renderResult,
    showError: renderError,
    setTheme(t) { currentTheme = t; if (root) root.setAttribute('data-theme', t); },
    setLength(l) { currentLength = l; },
    updateClaim(id, patch) {
      // find in current claims and rerender
      const node = panel && panel.querySelector(`.gistify-claim[data-claim-id="${id}"]`);
      if (!node) return;
      // we don't keep state here; caller must re-call showResult with merged data.
    },
    close() {
      const m = document.getElementById('gistify-mount');
      if (m) m.remove();
      root = panel = null;
    }
  };

  window.GistifyPanel = api;
})();
