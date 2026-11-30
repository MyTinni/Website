// Prerenders /privacy and /terms as static HTML at build time.
//
// Why: Google Play's policy checker (and other crawlers) do not execute JS.
// The SPA routes fetch legal_documents from Supabase client-side, which reads
// as an empty page to them — this was the cause of the Nov 2026 Play rejection.
// This script fetches the same published documents (same single source as the
// app's tc-gate) and writes dist/privacy.html + dist/terms.html, which Vercel
// serves at /privacy and /terms (cleanUrls) BEFORE the SPA rewrite.
//
// Trade-off: a newly published legal version needs a site redeploy to appear
// on these static pages (the in-app tc-gate still updates instantly).
//
// Failure mode: if Supabase is unreachable at build time, the script warns and
// exits 0 — the deploy proceeds and the SPA routes remain the fallback.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

const SITE = 'https://www.tasteologist.app';

async function q(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status} for ${path}`);
  return res.json();
}

async function getDoc(docKey, locale) {
  const docs = await q(
    `legal_documents?doc_key=eq.${docKey}&locale=eq.${locale}&published_at=not.is.null` +
      `&order=published_at.desc&limit=1&select=id,title,version,published_at`
  );
  if (!docs.length) throw new Error(`No published ${docKey}/${locale}`);
  const d = docs[0];
  const sections = await q(
    `legal_document_sections?document_id=eq.${d.id}&order=sort_order.asc&select=heading,body`
  );
  return { ...d, sections };
}

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fmtDate(iso, locale) {
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

function renderBody(body) {
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  let html = '';
  let inList = false;
  for (const l of lines) {
    if (l.startsWith('•')) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${esc(l.replace(/^•\s*/, ''))}</li>`;
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p>${esc(l)}</p>`;
    }
  }
  if (inList) html += '</ul>';
  return html;
}

function renderDoc(doc, locale) {
  const versionLine =
    locale === 'fr'
      ? `Version ${esc(doc.version)} · Publiée le ${fmtDate(doc.published_at, 'fr')}`
      : `Version ${esc(doc.version)} · Published ${fmtDate(doc.published_at, 'en')}`;
  const sections = doc.sections
    .map(
      (s) =>
        (s.heading ? `<h2>${esc(s.heading)}</h2>` : '') + renderBody(s.body)
    )
    .join('\n');
  return `<section lang="${locale}" id="${locale}">
  <h1>${esc(doc.title)}</h1>
  <p class="version">${versionLine}</p>
  ${sections}
</section>`;
}

function page({ slug, title, description, en, fr }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${SITE}/${slug}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="icon" type="image/png" href="/favicon.png" />
<style>
  @import url('https://fonts.googleapis.com/css2?family=Mate+SC&family=Mate:ital@0;1&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --red: rgb(139, 26, 26);
    --accent: rgb(238, 139, 96);
    --cream: rgb(232, 213, 181);
    --text: rgb(60, 20, 20);
  }
  body { background-color: var(--cream); color: var(--text); font-family: 'Mate', serif; }
  nav {
    position: sticky; top: 0; z-index: 100;
    display: flex; align-items: center; justify-content: space-between;
    padding: 18px 48px;
    background: rgba(232, 213, 181, 0.95);
    border-bottom: 1px solid rgba(139, 26, 26, 0.15);
  }
  .nav-logo { font-family: 'Mate SC', serif; font-size: 20px; color: var(--red); text-decoration: none; }
  .nav-back { font-size: 13px; color: var(--red); text-decoration: none; opacity: 0.6; letter-spacing: 0.05em; }
  .nav-back:hover { opacity: 1; }
  .page-wrap { max-width: 780px; margin: 0 auto; padding: 64px 48px 100px; }
  .page-label { font-family: 'Mate SC', serif; font-size: 11px; letter-spacing: 0.2em; color: var(--accent); margin-bottom: 12px; }
  .lang-switch { margin-bottom: 32px; font-size: 13px; }
  .lang-switch a { color: var(--red); text-decoration: underline; text-underline-offset: 3px; opacity: 0.8; margin-right: 16px; }
  h1 { font-family: 'Mate SC', serif; font-size: 34px; color: var(--red); margin-bottom: 8px; line-height: 1.15; }
  .version { font-size: 14px; font-style: italic; opacity: 0.65; margin-bottom: 36px; }
  h2 { font-family: 'Mate SC', serif; font-size: 19px; color: var(--red); margin: 36px 0 10px; }
  p { font-size: 15px; line-height: 1.85; opacity: 0.85; margin-bottom: 13px; }
  ul { margin: 12px 0 14px; padding-left: 0; list-style: none; }
  ul li { font-size: 15px; line-height: 1.8; opacity: 0.85; padding-left: 20px; position: relative; margin-bottom: 6px; }
  ul li::before { content: ''; position: absolute; left: 0; top: 11px; width: 6px; height: 6px; background: var(--accent); border-radius: 999px; }
  .divider { display: flex; align-items: center; gap: 16px; margin: 64px 0; }
  .divider-line { flex: 1; height: 1px; background: rgba(139, 26, 26, 0.2); }
  .divider-diamond { width: 7px; height: 7px; background: var(--accent); transform: rotate(45deg); flex-shrink: 0; }
  @media (max-width: 600px) {
    nav { padding: 16px 24px; }
    .page-wrap { padding: 48px 24px 80px; }
    h1 { font-size: 27px; }
  }
</style>
</head>
<body>
<nav>
  <a href="/" class="nav-logo">Tasteologist</a>
  <a href="/" class="nav-back">&larr; Back</a>
</nav>
<div class="page-wrap">
  <p class="page-label">Legal</p>
  <p class="lang-switch"><a href="#en">English</a><a href="#fr">Français</a></p>
  ${en}
  <div class="divider"><div class="divider-line"></div><div class="divider-diamond"></div><div class="divider-line"></div></div>
  ${fr}
</div>
</body>
</html>
`;
}

async function main() {
  if (!SUPABASE_URL || !ANON_KEY) {
    console.warn('[prerender-legal] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY not set — skipping prerender.');
    return;
  }
  const [privacyEn, privacyFr, termsEn, termsFr] = await Promise.all([
    getDoc('privacy', 'en'),
    getDoc('privacy', 'fr'),
    getDoc('terms', 'en'),
    getDoc('terms', 'fr'),
  ]);

  writeFileSync(
    join(dist, 'privacy.html'),
    page({
      slug: 'privacy',
      title: `${privacyEn.title} / ${privacyFr.title}`,
      description:
        'How Tasteologist (operated by MyTinni) collects and uses your personal data, in accordance with the GDPR.',
      en: renderDoc(privacyEn, 'en'),
      fr: renderDoc(privacyFr, 'fr'),
    })
  );
  console.log('[prerender-legal] wrote dist/privacy.html');

  writeFileSync(
    join(dist, 'terms.html'),
    page({
      slug: 'terms',
      title: `${termsEn.title} / ${termsFr.title}`,
      description:
        'The Terms & Conditions governing your use of the Tasteologist application and associated services.',
      en: renderDoc(termsEn, 'en'),
      fr: renderDoc(termsFr, 'fr'),
    })
  );
  console.log('[prerender-legal] wrote dist/terms.html');
}

main().catch((err) => {
  console.warn(`[prerender-legal] failed (${err.message}) — deploy proceeds, SPA routes remain the fallback.`);
  process.exit(0);
});
