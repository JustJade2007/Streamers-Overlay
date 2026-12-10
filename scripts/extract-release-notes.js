'use strict';

const fs = require('fs');
const path = require('path');

function normalizeVersion(version) {
  if (typeof version !== 'string' || !version.trim()) {
    return '';
  }
  return version.trim().replace(/^v/i, '');
}

/**
 * Extracts the Markdown body for a specific `## [<version>]` section from CHANGELOG.md.
 * Falls back to the first `## [...]` section if the exact version heading is absent.
 */
function extractChangelogSection(changelogText, targetVersion) {
  const normalized = normalizeVersion(targetVersion);
  const lines = String(changelogText || '').replace(/\r\n/g, '\n').split('\n');
  const headingRegex = /^##\s+\[([^\]]+)\](?:.*)?$/;

  const sections = [];
  let current = null;

  for (const line of lines) {
    const match = line.match(headingRegex);
    if (match) {
      if (current) {
        sections.push(current);
      }
      current = {
        version: normalizeVersion(match[1]),
        heading: line.trim(),
        lines: []
      };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) {
    sections.push(current);
  }

  let picked = null;
  if (normalized) {
    picked = sections.find((s) => s.version.toLowerCase() === normalized.toLowerCase()) || null;
  }
  if (!picked && sections.length > 0) {
    picked = sections[0];
  }

  if (!picked) {
    return normalized ? `Release v${normalized}.` : 'Release notes.';
  }

  const body = picked.lines.join('\n').trim();
  return body || `${picked.heading}`;
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--version' || arg === '--changelog' || arg === '--out') && i + 1 < argv.length) {
      opts[arg.slice(2)] = argv[++i];
    }
  }
  return opts;
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  const repoRoot = path.resolve(__dirname, '..');

  let version = opts.version;
  if (!version) {
    const pkgPath = path.join(repoRoot, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    version = pkg.version;
  }

  const changelogPath = opts.changelog
    ? path.resolve(opts.changelog)
    : path.join(repoRoot, 'CHANGELOG.md');
  const changelogText = fs.existsSync(changelogPath)
    ? fs.readFileSync(changelogPath, 'utf8')
    : '';

  const notes = extractChangelogSection(changelogText, version);

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${notes}\n`, 'utf8');
  } else {
    process.stdout.write(`${notes}\n`);
  }
}

module.exports = {
  normalizeVersion,
  extractChangelogSection
};
