// Page shell shared by every tool page (design system v2). Output is plain static HTML.

export const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800;900&family=Figtree:wght@400;500;600;700&family=Pixelify+Sans:wght@500;700&family=JetBrains+Mono:wght@400;600&display=swap';

/**
 * Content-Security-Policy for a tool page.
 * - default-src 'none': everything not listed is blocked.
 * - script-src 'self': only the page's own bundle. No inline scripts, no eval, no inline event handlers.
 * - style-src 'self' + the Google Fonts stylesheet host the whole site already uses. No 'unsafe-inline':
 *   the pages use no style attributes and no <style> blocks.
 * - connect-src: 'none', except on pages that opt in (the builder).
 */
export function csp({ connect = "'none'" } = {}) {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data:",
    `connect-src ${connect}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

// Builder: the user types an endpoint, so the host is unknown when the page is written.
// https: for any typed https endpoint, plus loopback http for a node or indexer on the same machine.
export const BUILDER_CONNECT = 'https: http://localhost:* http://127.0.0.1:*';

export const TOOLS = [
  { slug: 'decode', name: 'Transaction decoder', short: 'Read a raw transaction: inputs, outputs, fee and signatures.' },
  { slug: 'address', name: 'Address inspector', short: 'Check an address, a public key or a signed message.' },
  { slug: 'multisig', name: 'Multisig coordinator', short: 'Create an m-of-n address, track signatures, combine copies.' },
  { slug: 'builder', name: 'Transaction builder', short: 'Pick coins, add outputs, see the fee, export it unsigned.' },
  { slug: 'units', name: 'Units and fees', short: 'Convert DOGE and koinu, and calculate fees with Core numbers.' },
];

export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function shell(p) {
  const up = p.slug === '' ? '../' : '../../'; // to the site root
  const toolsRoot = p.slug === '' ? '' : '../'; // to /tools/
  const url = `https://dogejs.com/tools/${p.slug ? p.slug + '/' : ''}`;
  const order = [{ slug: '', name: 'Browser utilities' }, ...TOOLS];
  const idx = order.findIndex((t) => t.slug === p.slug);
  const prev = order[idx - 1] ?? { name: 'Light wallet', ext: `${up}wallet/` };
  const next = order[idx + 1] ?? { name: 'Command line', ext: `${up}cli/` };
  const href = (t) => (t.ext ? t.ext : t.slug === '' ? toolsRoot || './' : `${toolsRoot}${t.slug}/`);
  const crumbs = p.slug === ''
    ? `<a href="${up}">DogeJS</a> / Browser utilities`
    : `<a href="${up}">DogeJS</a> / <a href="${up}#toolkit">All tools</a> / <a href="${toolsRoot}">Browser utilities</a> / ${esc(p.crumb ?? p.title)}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${esc(csp({ connect: p.connect }))}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)} | DogeJS</title>
<meta name="description" content="${esc(p.description)}">
<meta name="theme-color" content="#FDC606">
<meta property="og:title" content="${esc(p.title)} | DogeJS">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${url}">
<meta property="og:site_name" content="DogeJS">
<meta property="og:image" content="https://dogejs.com/images/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${url}">
<link rel="icon" href="${up}images/favicon.png">
<link rel="stylesheet" href="${FONTS_CSS}">
<link rel="stylesheet" href="${up}styles.css">
<link rel="stylesheet" href="${up}ui.css">
<link rel="stylesheet" href="${toolsRoot}tools.css">
</head>
<body>

<a class="skip" href="#top">Skip to content</a>
<header class="top">
  <div class="wrap">
    <a href="${up}" aria-label="DogeJS home"><img src="${up}images/logo.png" alt="DogeJS" width="900" height="300"></a>
    <nav aria-label="Main">
      <a href="${up}pay/">Pay</a>
      <a href="${up}signin/">Sign-in</a>
      <a href="${up}wallet/">Wallet</a>
      <a href="${toolsRoot || './'}" aria-current="page">Tools</a>
      <a href="${up}cli/">CLI</a>
      <a href="${up}core/">Core</a>
      <a href="${up}backends/">Backends</a>
      <a href="${up}node/">Node</a>
      <a class="cta" href="#join">Contribute</a>
    </nav>
  </div>
</header>

<main id="top" class="ui">

<div class="u-pagehead">
  <div class="u-wrap">
    <p class="u-crumbs">${crumbs}</p>
    <h1>${esc(p.h1)}</h1>
    <p class="u-lead">${p.lead}</p>
    <p class="t-quiet">${p.quiet ?? 'Runs entirely in your browser.'}</p>
  </div>
</div>

${p.body}

<div class="u-wrap"><div class="u-pager">
  ${prev ? `<a href="${href(prev)}"><small>Previous</small>${esc(prev.name)}</a>` : '<span></span>'}
  ${next ? `<a class="next" href="${href(next)}"><small>Next</small>${esc(next.name)}</a>` : '<span></span>'}
</div></div>

</main>

<footer id="join">
  <div class="wrap">
    <div class="wow">wow.<br>come build.</div>
    <nav aria-label="Footer"><a href="${up}">Home</a><a href="${up}start/">Get started</a><a href="${up}shop/">Shop mode</a><a href="${up}link/">Payment links</a><a href="${up}tip/">Tip jars</a><a href="${up}watch/">Watch</a><a href="${up}pay/">Pay with DOGE</a><a href="${up}signin/">Sign in with Doge</a><a href="${up}wallet/">Light wallet</a><a href="${toolsRoot || './'}">Browser utilities</a><a href="${up}cli/">Command-line tools</a><a href="${up}core/">Core SDK</a><a href="${up}backends/">Backends</a><a href="${up}node/">Light node</a><a href="${up}#dogecoin">What is Dogecoin?</a></nav>
    <div class="fine">
      <div class="fine-strong">Email: <a href="mailto:hello@dogejs.com">hello@dogejs.com</a><br>Code: <a href="https://github.com/DogeJS-Dev">github.com/DogeJS-Dev</a></div>
      <p>DogeJS is an independent community project. It is not affiliated with the Dogecoin Foundation or any other Dogecoin organisation.</p>
    </div>
  </div>
</footer>

<div id="announcer" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
${p.script ? `<script src="${toolsRoot}js/${p.script}.js" defer></script>` : ''}
</body>
</html>
`;
}

/** A labelled field: label, control markup, optional help text under it. */
export const field = (id, label, control, help = '', { cls = '' } = {}) =>
  `<div class="t-field${cls ? ' ' + cls : ''}"><label for="${id}">${label}</label>${control}${help ? `<p class="u-help" id="${id}-hint">${help}</p>` : ''}</div>`;

/** A segmented control made of radio inputs. options: [value, label, checked?] */
export const segmented = (name, legend, options, idPrefix = '') =>
  `<fieldset class="t-seggroup"><legend>${legend}</legend><div class="t-seg">${options
    .map(([v, l, on], i) => `<label><input type="radio" name="${name}" value="${v}"${idPrefix ? ` id="${idPrefix}-${v}"` : ''}${on ? ' checked' : ''}><span>${l}</span></label>`)
    .join('')}</div></fieldset>`;

/** A file dropzone: a real file input with a label, plus drag and drop (wired by the page script). */
export const dropZone = (id, hint, { multiple = false, title = 'Open file' } = {}) => `<div class="drop t-drop" id="drop-${id}">
  <input type="file" id="file-${id}" accept=".json,.txt,.psbt,application/json,text/plain,application/octet-stream"${multiple ? ' multiple' : ''}>
  <label for="file-${id}"><span class="t-drop-title">${title}</span><span class="t-drop-hint">${hint}</span></label>
</div>`;

/** The primary action row: one button, a quiet "Load example" text button, optional extras. */
export const actions = (primary, { clear = false, sample = true } = {}) => `<div class="t-actions">
  ${primary}
  ${sample ? '<button type="button" class="t-textbtn" id="load-example">Load example</button>' : ''}
  ${clear ? '<button type="button" class="t-textbtn" id="clear">Clear</button>' : ''}
</div>
<p class="t-status" id="sample-note" role="status" aria-live="polite" hidden></p>`;

/** Quiet help text that says the page has no field for secrets (the guard still clears pasted ones). */
export const publicOnly = '<p class="u-help">Public data only. There is no field for a private key or recovery phrase here.</p>';
