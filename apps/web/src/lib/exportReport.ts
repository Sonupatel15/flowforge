import {
  type BoardComment,
  CATEGORY_META,
  type ConnectionEdge,
  EDGE_TYPE_META,
  resolveEdgeColor,
  resolveNodeColor,
  type RoleNode,
  type Story,
} from '@flowforge/shared';

import { buildRoleIOMatrix, edgePayloadText } from './flowAnalysis';

export interface ReportBoardData {
  name: string;
  description: string;
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  stories: Story[];
  comments: BoardComment[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Lightweight safe Markdown-to-HTML renderer for descriptions (bold, italic, headings, lists, paragraphs). */
function renderSimpleMarkdown(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  const lines = trimmed.split(/\r?\n/);
  const out: string[] = [];
  let inUl = false;
  let inOl = false;

  const formatInline = (text: string): string =>
    escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>');

  const closeLists = (): void => {
    if (inUl) {
      out.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      out.push('</ol>');
      inOl = false;
    }
  };

  for (const line of lines) {
    const bulletMatch = line.match(/^\s*[-*]\s+(.*)$/);
    const orderedMatch = line.match(/^\s*\d+\.\s+(.*)$/);
    const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
    const quoteMatch = line.match(/^>\s?(.*)$/);

    if (bulletMatch) {
      if (inOl) {
        out.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        out.push('<ul>');
        inUl = true;
      }
      out.push(`<li>${formatInline(bulletMatch[1])}</li>`);
    } else if (orderedMatch) {
      if (inUl) {
        out.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        out.push('<ol>');
        inOl = true;
      }
      out.push(`<li>${formatInline(orderedMatch[1])}</li>`);
    } else if (headingMatch) {
      closeLists();
      out.push(`<h4>${formatInline(headingMatch[1])}</h4>`);
    } else if (quoteMatch) {
      closeLists();
      out.push(`<blockquote>${formatInline(quoteMatch[1])}</blockquote>`);
    } else if (line.trim() === '') {
      closeLists();
    } else {
      closeLists();
      out.push(`<p>${formatInline(line)}</p>`);
    }
  }
  closeLists();
  return out.join('\n');
}

export function buildStandaloneHtmlReport(
  board: ReportBoardData,
  diagramDataUrl: string | null,
  options: {
    autoPrint?: boolean;
    /** Text description of the diagram image for screen readers (see lib/altText.ts). */
    diagramAlt?: string;
  } = {},
): string {
  const byId = new Map(board.nodes.map((n) => [n.id, n]));
  const exportedAt = new Date().toLocaleString();
  const openComments = board.comments.filter((c) => !c.resolved);
  const categoriesUsed = [...new Set(board.nodes.map((n) => n.category))];

  const roleCardsHtml = board.nodes
    .map((role) => {
      const color = resolveNodeColor(role.category, role.color);
      const metrics = role.metrics ?? [];
      const catLabel = CATEGORY_META[role.category].label;
      return `
      <article class="role-card" data-category="${role.category}" data-search="${escapeHtml(
        `${role.title} ${role.oneLiner} ${role.description} ${role.outcome} ${role.inputs.join(' ')} ${role.outputs.join(' ')} ${metrics.join(' ')}`.toLowerCase(),
      )}">
        <div class="role-accent" style="background:${color}"></div>
        <div class="role-body">
          <div class="role-header">
            <h3>${escapeHtml(role.title)}</h3>
            <span class="badge" style="background:${color}18;color:${color}">${escapeHtml(catLabel)}</span>
          </div>
          ${role.oneLiner ? `<p class="one-liner">${escapeHtml(role.oneLiner)}</p>` : ''}
          ${role.description ? `<div class="desc">${renderSimpleMarkdown(role.description)}</div>` : ''}
          ${
            role.outcome
              ? `<div class="value-box"><strong>Value Brought:</strong> ${escapeHtml(role.outcome)}</div>`
              : ''
          }
          ${
            metrics.length > 0
              ? `<div class="section-block">
                   <div class="section-label">Key Metrics / KPIs</div>
                   <div class="chip-row">${metrics
                     .map((m) => `<span class="chip chip-kpi">${escapeHtml(m)}</span>`)
                     .join('')}</div>
                 </div>`
              : ''
          }
          <div class="io-grid">
            <div class="io-col">
              <div class="section-label label-in">Inputs (${role.inputs.length})</div>
              ${
                role.inputs.length > 0
                  ? `<ul>${role.inputs.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`
                  : '<p class="muted">None defined</p>'
              }
            </div>
            <div class="io-col">
              <div class="section-label label-out">Outputs (${role.outputs.length})</div>
              ${
                role.outputs.length > 0
                  ? `<ul>${role.outputs.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>`
                  : '<p class="muted">None defined</p>'
              }
            </div>
          </div>
        </div>
      </article>`;
    })
    .join('\n');

  const edgeRowsHtml = board.edges
    .map((edge) => {
      const from = byId.get(edge.source)?.title ?? 'Unknown';
      const to = byId.get(edge.target)?.title ?? 'Unknown';
      const color = resolveEdgeColor(edge.type, edge.color);
      const arrow = edge.direction === 'two-way' ? '↔' : '→';
      return `
      <tr data-search="${escapeHtml(
        `${from} ${to} ${edge.label} ${edge.whatFlows} ${edge.outcome} ${edge.description}`.toLowerCase(),
      )}">
        <td><strong>${escapeHtml(from)}</strong> <span style="color:${color}">${arrow}</span> <strong>${escapeHtml(to)}</strong></td>
        <td><span class="badge" style="background:${color}18;color:${color}">${escapeHtml(EDGE_TYPE_META[edge.type].label)}</span>${edge.label ? `<div class="sub">${escapeHtml(edge.label)}</div>` : ''}</td>
        <td>${escapeHtml(edge.whatFlows || '—')}</td>
        <td class="value-cell">${escapeHtml(edge.outcome || '—')}</td>
        <td>${escapeHtml(edge.description || '—')}</td>
      </tr>`;
    })
    .join('\n');

  const storiesHtml =
    board.stories.length > 0
      ? `
      <section class="page-break">
        <h2>Operating Cycles &amp; Walkthrough Stories (${board.stories.length})</h2>
        <div class="story-list">
          ${board.stories
            .map(
              (story) => `
            <div class="story-card">
              <h3>${escapeHtml(story.name)} <span class="muted">(${story.steps.length} steps)</span></h3>
              <ol class="story-steps">
                ${story.steps
                  .map(
                    (step) => `
                  <li>
                    <strong>${escapeHtml(step.title || 'Step')}</strong>
                    ${step.caption ? `<div class="step-caption">${escapeHtml(step.caption)}</div>` : ''}
                  </li>`,
                  )
                  .join('')}
              </ol>
            </div>`,
            )
            .join('')}
        </div>
      </section>`
      : '';

  const commentsHtml =
    openComments.length > 0
      ? `
      <section>
        <h2>Open Reviewer Comments (${openComments.length})</h2>
        <ul class="comment-list">
          ${openComments
            .map(
              (c) => `
            <li>
              <strong>${escapeHtml(c.author || 'Reviewer')}</strong>
              <span class="muted">(${escapeHtml(c.targetType)})</span>:
              ${escapeHtml(c.text)}
            </li>`,
            )
            .join('')}
        </ul>
      </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(board.name)} — FlowForge Report</title>
<style>
  :root {
    --bg: #f8fafc; --surface: #ffffff; --text: #0f172a; --muted: #64748b;
    --border: #e2e8f0; --primary: #4f46e5;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--text); line-height: 1.5; padding: 28px;
  }
  .container { max-width: 1200px; margin: 0 auto; }
  header.hero {
    background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
    padding: 24px 28px; margin-bottom: 24px;
  }
  header.hero h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
  header.hero p { margin: 0; color: var(--muted); font-size: 14px; }
  .stats { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 16px; }
  .stat {
    background: #f1f5f9; border-radius: 10px; padding: 10px 16px; min-width: 110px;
  }
  .stat .num { font-size: 20px; font-weight: 700; color: var(--text); }
  .stat .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  h2 { font-size: 18px; margin: 28px 0 12px; letter-spacing: -0.01em; }
  .diagram-box {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    padding: 16px; text-align: center;
  }
  .diagram-box img { max-width: 100%; height: auto; border-radius: 8px; cursor: zoom-in; }
  .controls {
    display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0;
  }
  .controls input {
    flex: 1; min-width: 220px; padding: 8px 12px; border-radius: 8px;
    border: 1px solid var(--border); font-size: 13px; background: var(--surface);
  }
  .filter-btn {
    padding: 6px 12px; border-radius: 999px; border: 1px solid var(--border);
    background: var(--surface); font-size: 12px; font-weight: 600; cursor: pointer; color: var(--muted);
  }
  .filter-btn.active { background: var(--primary); color: #fff; border-color: var(--primary); }
  .roles-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px; }
  .role-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    overflow: hidden; break-inside: avoid;
  }
  .role-accent { height: 5px; }
  .role-body { padding: 16px; }
  .role-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .role-header h3 { margin: 0; font-size: 16px; }
  .badge {
    display: inline-block; padding: 2px 8px; border-radius: 999px;
    font-size: 11px; font-weight: 600; white-space: nowrap;
  }
  .one-liner { margin: 6px 0 10px; font-size: 13px; color: #334155; font-weight: 500; }
  .desc { font-size: 12.5px; color: #334155; margin-bottom: 10px; }
  .desc p { margin: 4px 0; }
  .desc ul, .desc ol { margin: 4px 0; padding-left: 18px; }
  .desc blockquote { margin: 6px 0; padding-left: 10px; border-left: 3px solid var(--border); color: var(--muted); }
  .value-box {
    background: #fffbeb; border: 1px solid #fde68a; color: #78350f;
    border-radius: 8px; padding: 8px 10px; font-size: 12px; margin: 10px 0;
  }
  .section-block { margin-top: 10px; }
  .section-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin-bottom: 4px; }
  .label-in { color: #0369a1; }
  .label-out { color: #047857; }
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip-kpi {
    background: #f5f3ff; color: #5b21b6; border: 1px solid #ddd6fe;
    border-radius: 6px; padding: 2px 8px; font-size: 11.5px; font-weight: 600;
  }
  .io-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
  .io-col ul { margin: 4px 0 0; padding-left: 16px; font-size: 12px; }
  .io-col li { margin-bottom: 2px; }
  .muted { color: var(--muted); font-size: 12px; }
  table { width: 100%; border-collapse: collapse; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; font-size: 12.5px; }
  th { background: #f1f5f9; text-align: left; padding: 10px 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); border-bottom: 1px solid var(--border); }
  td { padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
  .sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .value-cell { color: #92400e; font-weight: 500; }
  .story-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); gap: 16px; }
  .story-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; break-inside: avoid; }
  .story-card h3 { margin: 0 0 10px; font-size: 15px; }
  .story-steps { margin: 0; padding-left: 20px; font-size: 12.5px; }
  .story-steps li { margin-bottom: 8px; }
  .step-caption { color: var(--muted); font-size: 12px; }
  .comment-list { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px 24px; font-size: 13px; }
  .hidden { display: none !important; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  @media print {
    body { background: #fff; padding: 0; }
    .no-print { display: none !important; }
    .page-break { page-break-before: always; }
    header.hero, .diagram-box, .role-card, table, .story-card { border-color: #cbd5e1; }
  }
</style>
</head>
<body>
<main class="container">
  <header class="hero">
    <h1>${escapeHtml(board.name)}</h1>
    ${board.description ? `<p>${escapeHtml(board.description)}</p>` : ''}
    <div class="stats">
      <div class="stat"><div class="num">${board.nodes.length}</div><div class="lbl">Roles</div></div>
      <div class="stat"><div class="num">${board.edges.length}</div><div class="lbl">Connections</div></div>
      <div class="stat"><div class="num">${board.stories.length}</div><div class="lbl">Flow Stories</div></div>
      <div class="stat"><div class="num">${exportedAt}</div><div class="lbl">Exported</div></div>
    </div>
  </header>

  ${
    diagramDataUrl
      ? `<section>
          <h2>Architecture &amp; Flow Diagram</h2>
          <div class="diagram-box">
            <img src="${diagramDataUrl}" alt="${escapeHtml(options.diagramAlt || `${board.name} diagram`)}" onclick="window.open(this.src, '_blank')" />
          </div>
        </section>`
      : ''
  }

  <div class="controls no-print">
    <input id="searchInput" type="search" aria-label="Filter roles and connections" placeholder="Filter roles, KPIs, inputs, outputs, or connections…" />
    <button type="button" class="filter-btn active" aria-pressed="true" data-cat="all">All (${board.nodes.length})</button>
    ${categoriesUsed
      .map(
        (cat) =>
          `<button type="button" class="filter-btn" aria-pressed="false" data-cat="${cat}">${escapeHtml(CATEGORY_META[cat].label)}</button>`,
      )
      .join('')}
  </div>

  <section>
    <h2>Roles, KPIs &amp; Value Specifications</h2>
    <div class="roles-grid" id="rolesGrid">${roleCardsHtml}</div>
  </section>

  <section class="page-break">
    <h2>Connections &amp; Value-Enhancement Matrix</h2>
    <table>
      <caption class="sr-only">Connections between roles</caption>
      <thead>
        <tr>
          <th scope="col">From → To</th>
          <th scope="col">Relationship</th>
          <th scope="col">What Flows (Input / Output)</th>
          <th scope="col">How It Enhances Value</th>
          <th scope="col">Details</th>
        </tr>
      </thead>
      <tbody id="edgesBody">${edgeRowsHtml}</tbody>
    </table>
  </section>

  ${storiesHtml}
  ${commentsHtml}
</main>
<script>
  (function() {
    var activeCat = 'all';
    var searchEl = document.getElementById('searchInput');
    var buttons = document.querySelectorAll('.filter-btn');
    function applyFilter() {
      var q = (searchEl && searchEl.value || '').trim().toLowerCase();
      document.querySelectorAll('.role-card').forEach(function(card) {
        var catOk = activeCat === 'all' || card.dataset.category === activeCat;
        var textOk = !q || (card.dataset.search || '').indexOf(q) !== -1;
        card.classList.toggle('hidden', !(catOk && textOk));
      });
      document.querySelectorAll('#edgesBody tr').forEach(function(row) {
        var textOk = !q || (row.dataset.search || '').indexOf(q) !== -1;
        row.classList.toggle('hidden', !textOk);
      });
    }
    if (searchEl) searchEl.addEventListener('input', applyFilter);
    buttons.forEach(function(btn) {
      btn.addEventListener('click', function() {
        activeCat = btn.dataset.cat;
        buttons.forEach(function(b) {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
        applyFilter();
      });
    });
    ${options.autoPrint ? 'window.addEventListener("load", function() { setTimeout(function() { window.print(); }, 250); });' : ''}
  })();
</script>
</body>
</html>`;
}

function csvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildBoardCsv(nodes: RoleNode[], edges: ConnectionEdge[]): string {
  const rows = buildRoleIOMatrix(nodes, edges);
  const header = [
    'Role',
    'Category',
    'Summary',
    'KPIs / Metrics',
    'Inputs (Defined)',
    'Inputs (Received From Roles)',
    'Outputs (Defined)',
    'Outputs (Sent To Roles)',
    'Value Brought (Outcome)',
  ];
  const lines = [header.map(csvCell).join(',')];

  for (const row of rows) {
    const received = row.receivedFrom
      .map((entry) => `${entry.otherRole.title}: ${edgePayloadText(entry.edge)}`)
      .join(' | ');
    const sent = row.sentTo
      .map((entry) => `${entry.otherRole.title}: ${edgePayloadText(entry.edge)}`)
      .join(' | ');
    lines.push(
      [
        row.role.title,
        CATEGORY_META[row.role.category].label,
        row.role.oneLiner,
        (row.role.metrics ?? []).join(' | '),
        row.role.inputs.join(' | '),
        received,
        row.role.outputs.join(' | '),
        sent,
        row.role.outcome,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\n')}`;
}
