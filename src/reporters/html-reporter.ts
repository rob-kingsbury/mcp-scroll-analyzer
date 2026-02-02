/**
 * HTML report generator
 */

import type { AnalysisResult } from '../types.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function generateHTMLReport(analysis: AnalysisResult): string {
  const { extraction } = analysis;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Scroll Animation Analysis - ${escapeHtml(analysis.url)}</title>
  <style>
    :root {
      --bg: #1a1a2e;
      --surface: #16213e;
      --primary: #0f3460;
      --accent: #e94560;
      --text: #eee;
      --muted: #888;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      padding: 2rem;
    }
    .container { max-width: 1200px; margin: 0 auto; }
    h1 { color: var(--accent); margin-bottom: 1rem; }
    h2 { color: var(--text); border-bottom: 2px solid var(--primary); padding-bottom: 0.5rem; margin: 2rem 0 1rem; }
    h3 { color: var(--muted); margin: 1rem 0 0.5rem; }
    .card {
      background: var(--surface);
      border-radius: 8px;
      padding: 1.5rem;
      margin: 1rem 0;
    }
    .stat {
      display: inline-block;
      padding: 0.5rem 1rem;
      background: var(--primary);
      border-radius: 4px;
      margin: 0.25rem;
    }
    .stat-value { font-size: 1.5rem; font-weight: bold; color: var(--accent); }
    .stat-label { font-size: 0.8rem; color: var(--muted); }
    pre {
      background: #0d1117;
      padding: 1rem;
      border-radius: 8px;
      overflow-x: auto;
      font-size: 0.85rem;
    }
    code { font-family: 'Fira Code', monospace; }
    .timeline {
      border-left: 3px solid var(--accent);
      padding-left: 1.5rem;
      margin-left: 0.5rem;
    }
    .timeline-item {
      margin: 1rem 0;
      padding: 0.75rem;
      background: var(--primary);
      border-radius: 4px;
    }
    .badge {
      display: inline-block;
      padding: 0.2rem 0.5rem;
      background: var(--accent);
      border-radius: 3px;
      font-size: 0.75rem;
      margin-right: 0.5rem;
    }
    ul { list-style: none; }
    li { padding: 0.25rem 0; }
    li::before { content: "→ "; color: var(--accent); }
    a { color: var(--accent); }
    .error { color: #ff6b6b; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Scroll Animation Analysis</h1>

    <div class="card">
      <h2>Page Information</h2>
      <p><strong>URL:</strong> <a href="${escapeHtml(analysis.url)}" target="_blank">${escapeHtml(analysis.url)}</a></p>
      <p><strong>Analyzed:</strong> ${analysis.analyzedAt}</p>
      <p><strong>Page Height:</strong> ${analysis.totalHeight}px</p>
    </div>

    <div class="card">
      <h2>Summary</h2>
      <div class="stat">
        <div class="stat-value">${extraction.gsapCalls.length}</div>
        <div class="stat-label">GSAP Calls</div>
      </div>
      <div class="stat">
        <div class="stat-value">${extraction.scrollTriggers.length}</div>
        <div class="stat-label">ScrollTriggers</div>
      </div>
      <div class="stat">
        <div class="stat-value">${extraction.lenisConfig ? '✓' : '✗'}</div>
        <div class="stat-label">Lenis</div>
      </div>
      <div class="stat">
        <div class="stat-value">${extraction.cssKeyframes.length}</div>
        <div class="stat-label">CSS Keyframes</div>
      </div>
      <div class="stat">
        <div class="stat-value">${analysis.frames.length}</div>
        <div class="stat-label">Frames</div>
      </div>
    </div>

    <div class="card">
      <h2>GSAP Code</h2>
      ${extraction.gsapCalls.length > 0 ? extraction.gsapCalls.slice(0, 15).map((call, i) => `
        <h3>
          <span class="badge">gsap.${call.type}</span>
          ${escapeHtml(call.target)}
        </h3>
        <pre><code>${escapeHtml(call.source.slice(0, 400))}${call.source.length > 400 ? '...' : ''}</code></pre>
      `).join('') : '<p>No GSAP calls found</p>'}
    </div>

    <div class="card">
      <h2>ScrollTriggers</h2>
      ${extraction.scrollTriggers.length > 0 ? `
        <ul>
          ${extraction.scrollTriggers.map(st => `
            <li>
              <strong>${escapeHtml(String(st.trigger || 'unknown'))}</strong>
              - start: ${escapeHtml(String(st.start || 'default'))},
              end: ${escapeHtml(String(st.end || 'default'))},
              scrub: ${st.scrub !== undefined ? st.scrub : 'no'},
              pin: ${st.pin ? 'yes' : 'no'}
            </li>
          `).join('')}
        </ul>
      ` : '<p>No ScrollTriggers found</p>'}
    </div>

    ${extraction.lenisConfig ? `
    <div class="card">
      <h2>Lenis Configuration</h2>
      <pre><code>${escapeHtml(extraction.lenisConfig.source || JSON.stringify(extraction.lenisConfig, null, 2))}</code></pre>
    </div>
    ` : ''}

    <div class="card">
      <h2>CSS Keyframes</h2>
      ${extraction.cssKeyframes.length > 0 ? extraction.cssKeyframes.slice(0, 10).map(k => `
        <h3>@keyframes ${escapeHtml(k.name)}</h3>
        <pre><code>${escapeHtml(k.rules)}</code></pre>
      `).join('') : '<p>No CSS keyframes found</p>'}
    </div>

    <div class="card">
      <h2>Animation Timeline</h2>
      <div class="timeline">
        ${analysis.frames.filter(f => f.activeAnimations.length > 0).slice(0, 20).map(f => `
          <div class="timeline-item">
            <strong>${f.scrollPercent.toFixed(1)}%</strong> (${f.scrollY}px)
            <ul>
              ${f.activeAnimations.map(a => `<li>${escapeHtml(a.selector)}</li>`).join('')}
            </ul>
          </div>
        `).join('') || '<p>No active animations captured</p>'}
      </div>
    </div>

    ${extraction.errors.length > 0 ? `
    <div class="card">
      <h2>Errors</h2>
      <ul class="error">
        ${extraction.errors.map(e => `<li>[${e.type}] ${escapeHtml(e.message)}</li>`).join('')}
      </ul>
    </div>
    ` : ''}

    <footer style="margin-top: 2rem; text-align: center; color: var(--muted);">
      Generated by MCP Scroll Analyzer
    </footer>
  </div>
</body>
</html>`;
}
