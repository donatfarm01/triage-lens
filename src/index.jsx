import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  DynamicTable,
  Heading,
  Lozenge,
  SectionMessage,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// Lozenge colour per verdict: red means "look at this now", yellow means
// "queue it soon", green means "nothing urgent".
function verdictAppearance(verdict) {
  if (verdict === 'Triage now') return 'removed';
  if (verdict === 'Soon') return 'moved';
  return 'success';
}

const App = () => {
  const context = useProductContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const issueKey = context && context.extension && context.extension.issue
    ? context.extension.issue.key
    : null;

  const load = async (key) => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('getTriage', { issueKey: key });
      setData(result);
    } catch (err) {
      setError(err && err.message ? err.message : 'Failed to load triage data.');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (issueKey) {
      load(issueKey);
    }
  }, [issueKey]);

  if (!issueKey) {
    return <Text>Open this panel from a Jira issue to see its triage context.</Text>;
  }

  if (loading) {
    return <Text>Loading triage data for {issueKey}…</Text>;
  }

  if (error) {
    return (
      <SectionMessage title="Triage Lens could not load" appearance="error">
        <Text>{error}</Text>
        <Text>Check that the app has the read:jira-work scope and that you can view this issue, then try again.</Text>
      </SectionMessage>
    );
  }

  if (!data || !data.issue || !data.score) {
    return (
      <SectionMessage title="Triage Lens returned no data" appearance="warning">
        <Text>
          The triage service answered but returned no usable data for {issueKey}. Try refreshing.
        </Text>
        <Button appearance="default" onClick={() => load(issueKey)}>
          Refresh triage data
        </Button>
      </SectionMessage>
    );
  }

  const { issue, score, related = [], duplicates = [] } = data;
  const breakdown = score.breakdown || {};

  return (
    <>
      <Heading size="medium">Triage Lens — {issue.key}</Heading>
      <Text>{issue.summary}</Text>
      <Text>
        {issue.type} · {issue.status} · {issue.priority || 'No priority'} · {issue.assignee}
      </Text>

      <Heading size="small">Priority score: {score.total} / 100</Heading>
      <Lozenge appearance={verdictAppearance(score.verdict)}>{score.verdict}</Lozenge>
      <Text>
        Priority {breakdown.priority} · Type {breakdown.type} · Age {breakdown.age} · Staleness{' '}
        {breakdown.staleness} · Linked issues {breakdown.links} · Comments {breakdown.comments}
      </Text>
      <Text>
        Created {issue.ageDays} days ago · last updated {issue.staleDays} days ago ·{' '}
        {issue.linkCount} linked issues · {issue.commentCount} comments
      </Text>

      <Heading size="small">Possible duplicates ({duplicates.length})</Heading>
      {duplicates.length === 0 ? (
        <Text>No issue in this project looks like a duplicate of this one.</Text>
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'issue', content: 'Issue' },
              { key: 'summary', content: 'Summary' },
              { key: 'status', content: 'Status' },
              { key: 'similarity', content: 'Similarity' },
            ],
          }}
          rows={duplicates.map((row) => ({
            key: row.key,
            cells: [
              { key: 'issue', content: row.key },
              { key: 'summary', content: row.summary },
              { key: 'status', content: row.status },
              { key: 'similarity', content: `${Math.round(row.similarity * 100)}%` },
            ],
          }))}
        />
      )}

      <Heading size="small">Related issues ({related.length})</Heading>
      {related.length === 0 ? (
        <Text>No related issues found in this project. The search uses keywords from the summary.</Text>
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'issue', content: 'Issue' },
              { key: 'summary', content: 'Summary' },
              { key: 'status', content: 'Status' },
              { key: 'priority', content: 'Priority' },
              { key: 'updated', content: 'Updated' },
            ],
          }}
          rows={related.map((row) => ({
            key: row.key,
            cells: [
              { key: 'issue', content: row.key },
              { key: 'summary', content: row.summary },
              { key: 'status', content: row.status },
              { key: 'priority', content: row.priority || '—' },
              { key: 'updated', content: row.updated ? row.updated.slice(0, 10) : '—' },
            ],
          }))}
        />
      )}

      {data.jql ? <Text>Search used: {data.jql}</Text> : null}
      <Button appearance="default" onClick={() => load(issueKey)}>
        Refresh triage data
      </Button>
    </>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
