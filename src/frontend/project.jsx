// Jira project page: every decision in the project, with what needs review first.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Stack, Inline, Heading, Text, Em, Lozenge, Link, DynamicTable, SectionMessage, Spinner, Select, Box, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';

const STATUS = { 'needs-review': ['Needs review', 'moved'], proposed: ['Proposed', 'new'], active: ['Active', 'success'], superseded: ['Superseded', 'removed'] };
const OPTIONS = [{ label: 'All statuses', value: 'all' }, { label: 'Needs review', value: 'needs-review' }, { label: 'Active', value: 'active' }, { label: 'Proposed', value: 'proposed' }, { label: 'Superseded', value: 'superseded' }];

function App() {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState(OPTIONS[0]);
  useEffect(() => { invoke('projectState').then(setData); }, []);
  if (!data) return <Spinner label="Loading" />;
  const rows = data.rows.filter(r => filter.value === 'all' || r.status === filter.value);
  const review = data.rows.filter(r => r.status === 'needs-review').length;
  const head = { cells: [{ key: 's', content: 'Status' }, { key: 'd', content: 'Decision' }, { key: 'i', content: 'Issue' }, { key: 'src', content: 'Source' }] };
  const body = rows.map(r => ({
    key: r.id,
    cells: [
      { key: 's', content: <Lozenge appearance={(STATUS[r.status] || [])[1]}>{(STATUS[r.status] || [r.status])[0]}</Lozenge> },
      { key: 'd', content: <Stack space="space.050"><Text>{r.hidden ? 'A decision from a page you cannot open' : r.title}</Text>{r.status === 'needs-review' && <Text><Em>{r.reviewReason}</Em></Text>}</Stack> },
      { key: 'i', content: <Text>{r.issueKey} · {r.issueSummary}</Text> },
      { key: 'src', content: r.hidden ? <Text><Em>no access</Em></Text> : r.source ? (r.hidden ? <Text><Em>no access</Em></Text> : <Link href={r.source.url} openNewTab>{r.source.title} v{r.lastVerifiedVersion || r.source.version}</Link>) : <Text>—</Text> }
    ]
  }));
  return (
    <Stack space="space.200">
      <Heading size="medium">Decision Trail · {data.projectKey}</Heading>
      <Text>What this project decided, why, and which decisions lost their source.</Text>
      {review > 0 && <SectionMessage appearance="warning"><Text>{review} decision(s) need review because their source document changed.</Text></SectionMessage>}
      <Box xcss={xcss({ maxWidth: '260px' })}><Select options={OPTIONS} value={filter} onChange={setFilter} /></Box>
      <DynamicTable head={head} rows={body} emptyView="No decisions recorded in this project yet." rowsPerPage={20} />
    </Stack>
  );
}
ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
