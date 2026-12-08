import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';

// Fields requested from the Jira REST API. The enhanced search endpoint
// (/rest/api/3/search/jql) defaults to returning only `id`, so every field
// the panel needs must be listed explicitly here.
const ISSUE_FIELDS = [
  'summary',
  'issuetype',
  'priority',
  'status',
  'assignee',
  'created',
  'updated',
  'comment',
  'issuelinks',
  'labels',
];

const MAX_RELATED = 10;
const MAX_DUPLICATES = 3;
const DUPLICATE_SIMILARITY = 0.45;

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with',
  'is', 'are', 'was', 'were', 'be', 'been', 'by', 'at', 'from', 'as',
  'it', 'its', 'this', 'that', 'these', 'those', 'not', 'no', 'when',
  'after', 'before', 'when', 'while', 'should', 'would', 'could', 'can',
  'do', 'does', 'did', 'have', 'has', 'had', 'will', 'user', 'issue',
  'error', 'bug', 'fix', 'please', 'need', 'needs', 'add', 'new',
]);

// Split a summary into lowercase word tokens, dropping stopwords and
// tokens shorter than 3 characters. Used both for the JQL keyword search
// and for the duplicate-similarity comparison.
function tokenize(text) {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word));
}

// Keep the most informative keywords: longest first (longer words are
// usually the most specific), de-duplicated, capped at 5 so the JQL
// stays short and the search stays fast.
function extractKeywords(summary) {
  const seen = new Set();
  const unique = tokenize(summary).filter((word) => {
    if (seen.has(word)) return false;
    seen.add(word);
    return true;
  });
  unique.sort((a, b) => b.length - a.length);
  return unique.slice(0, 5);
}

// Jaccard similarity between two token sets: 0 = nothing in common,
// 1 = identical. Used to rank duplicate candidates.
function jaccardSimilarity(tokensA, tokensB) {
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return intersection / (setA.size + setB.size - intersection);
}

function escapeJqlTerm(term) {
  return term.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function daysBetween(earlierIso, laterDate) {
  if (!earlierIso) return 0;
  const ms = laterDate.getTime() - new Date(earlierIso).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}

// Priority score, 0-100, with a per-factor breakdown so the panel can
// show *why* an issue scored what it did. Weights are deliberate:
// declared priority and issue type matter most, then age and staleness,
// then how connected / discussed the issue is.
function computeScore(issue) {
  const fields = issue.fields || {};
  const now = new Date();
  const ageDays = daysBetween(fields.created, now);
  const staleDays = daysBetween(fields.updated, now);
  const linkCount = Array.isArray(fields.issuelinks) ? fields.issuelinks.length : 0;
  const commentCount = fields.comment && typeof fields.comment.total === 'number'
    ? fields.comment.total
    : 0;

  const priorityName = (fields.priority && fields.priority.name) || '';
  const priorityPoints = {
    Highest: 30,
    High: 24,
    Medium: 15,
    Low: 8,
    Lowest: 4,
  }[priorityName] ?? 10;

  const typeName = (fields.issuetype && fields.issuetype.name) || '';
  const typePoints = {
    Bug: 15,
    Story: 10,
    Task: 8,
    'Sub-task': 6,
    Epic: 5,
  }[typeName] ?? 5;

  const breakdown = {
    priority: priorityPoints,
    type: typePoints,
    age: Math.round(Math.min(ageDays, 30) * 0.5),
    staleness: Math.round(Math.min(staleDays, 30) * 0.5),
    links: Math.min(linkCount, 5) * 2,
    comments: Math.min(commentCount, 10),
  };

  let total = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
  total = Math.min(100, total);

  // A resolved issue needs no triage, however hot it once was.
  const statusCategory = fields.status && fields.status.statusCategory
    ? fields.status.statusCategory.key
    : '';
  if (statusCategory === 'done') {
    total = Math.min(total, 5);
  }

  const verdict = total >= 70 ? 'Triage now' : total >= 40 ? 'Soon' : 'Low';
  return { total, verdict, breakdown, ageDays, staleDays, linkCount, commentCount };
}

// Fetch one issue by key. Uses asApp() so the panel works for any viewer
// with Jira access, not only the installing admin.
async function fetchIssue(issueKey) {
  const response = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${ISSUE_FIELDS.join(',')}`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(`Failed to load issue ${issueKey} (HTTP ${response.status}).`);
  }
  return response.json();
}

// Search for issues in the same project whose summary mentions the same
// keywords. Uses the current enhanced search endpoint: the legacy
// /rest/api/3/search was removed from Jira Cloud in 2025 (HTTP 410) and
// must not be used. Pagination uses nextPageToken; the endpoint returns
// no `total`, so callers must not read one.
async function searchRelated(projectKey, currentKey, keywords) {
  const clauses = keywords.map((word) => `summary ~ "${escapeJqlTerm(word)}"`).join(' OR ');
  const jql = `project = ${projectKey} AND key != ${currentKey} AND (${clauses}) ORDER BY updated DESC`;

  const response = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jql,
      fields: ['key', 'summary', 'status', 'priority', 'issuetype', 'updated'],
      maxResults: MAX_RELATED,
    }),
  });
  if (!response.ok) {
    throw new Error(`Related-issue search failed (HTTP ${response.status}).`);
  }
  const data = await response.json();
  return { issues: Array.isArray(data.issues) ? data.issues : [], jql };
}

function toRelatedRow(issue, similarity) {
  const fields = issue.fields || {};
  return {
    key: issue.key,
    summary: fields.summary || '',
    status: (fields.status && fields.status.name) || '',
    priority: (fields.priority && fields.priority.name) || '',
    type: (fields.issuetype && fields.issuetype.name) || '',
    updated: fields.updated || '',
    similarity: Math.round(similarity * 100) / 100,
  };
}

const resolver = new Resolver();

resolver.define('getTriage', async (req) => {
  const issueKey = req.payload && req.payload.issueKey;
  console.log(`getTriage called for ${String(issueKey)}`);
  try {
    if (!issueKey || !/^[A-Za-z0-9]+-\d+$/.test(issueKey)) {
      throw new Error(`Invalid issue key: ${String(issueKey)}.`);
    }

    const issue = await fetchIssue(issueKey);
    const fields = issue.fields || {};
    const projectKey = issueKey.split('-')[0].toUpperCase();
    const summaryTokens = tokenize(fields.summary || '');
    const keywords = extractKeywords(fields.summary || '');
    console.log(`getTriage ${issueKey}: issue loaded, project ${projectKey}, keywords [${keywords.join(', ')}]`);

    let related = [];
    let duplicates = [];
    let jql = '';
    if (keywords.length > 0) {
      const result = await searchRelated(projectKey, issueKey, keywords);
      jql = result.jql;
      console.log(`getTriage ${issueKey}: search returned ${result.issues.length} candidates`);
      related = result.issues.map((candidate) => {
        const similarity = jaccardSimilarity(summaryTokens, tokenize(candidate.fields.summary || ''));
        return toRelatedRow(candidate, similarity);
      });
      duplicates = related
        .filter((row) => row.similarity >= DUPLICATE_SIMILARITY)
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, MAX_DUPLICATES);
    }

    const score = computeScore(issue);
    console.log(`getTriage ${issueKey}: done, score ${score.total}, related ${related.length}, duplicates ${duplicates.length}`);

    return {
      issue: {
        key: issue.key,
        summary: fields.summary || '',
        type: (fields.issuetype && fields.issuetype.name) || '',
        status: (fields.status && fields.status.name) || '',
        priority: (fields.priority && fields.priority.name) || '',
        assignee: fields.assignee ? fields.assignee.displayName : 'Unassigned',
        created: fields.created || '',
        updated: fields.updated || '',
        ageDays: score.ageDays,
        staleDays: score.staleDays,
        linkCount: score.linkCount,
        commentCount: score.commentCount,
      },
      score: {
        total: score.total,
        verdict: score.verdict,
        breakdown: score.breakdown,
      },
      related,
      duplicates,
      jql,
    };
  } catch (error) {
    console.error(`getTriage failed for ${String(issueKey)}:`, error);
    throw error;
  }
});

export const handler = resolver.getDefinitions();
