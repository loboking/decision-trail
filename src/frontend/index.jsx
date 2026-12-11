// Jira issue panel: the decisions behind this issue, each tied to the exact sentence
// in Confluence that justifies it.
import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box, Stack, Inline, Text, Strong, Em, Heading, Lozenge, Button, ButtonGroup, LoadingButton, Link,
  SectionMessage, Textfield, TextArea, Label, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, ModalTransition,
  Spinner, Tag, Tooltip, xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';

const STATUS = {
  'needs-review': { label: 'Needs review', appearance: 'moved' },
  proposed: { label: 'Proposed', appearance: 'new' },
  active: { label: 'Active', appearance: 'success' },
  superseded: { label: 'Superseded', appearance: 'removed' }
};

const card = xcss({ borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius', padding: 'space.150' });
const warnCard = xcss({ borderColor: 'color.border.warning', borderWidth: 'border.width.outline', borderStyle: 'solid', borderRadius: 'border.radius', padding: 'space.150', backgroundColor: 'color.background.warning' });
const quoteBox = xcss({ borderLeftColor: 'color.border.discovery', borderLeftWidth: 'border.width.outline', borderLeftStyle: 'solid', paddingLeft: 'space.100' });

const fmt = (iso) => { if (!iso) return ''; const d = new Date(iso); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };
const ORIGIN = { rovo: 'Rovo', scanner: 'scanner', manual: 'manual' };

function Decision({ d, onAct, onEdit, busy }) {
  const st = STATUS[d.status] || { label: d.status, appearance: 'default' };
  const src = d.source;
  if (d.hidden) return (
    <Box xcss={card}>
      <Inline space="space.100" alignBlock="center"><Lozenge appearance={st.appearance}>{st.label}</Lozenge><Text><Em>A decision from a page you cannot open. Ask its owner for access.</Em></Text></Inline>
    </Box>
  );
  return (
    <Box xcss={d.status === 'needs-review' ? warnCard : card}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={st.appearance} isBold={d.status === 'needs-review'}>{st.label}</Lozenge>
          <Strong>{d.title}</Strong>
        </Inline>
        {d.rationale && <Text><Strong>Why: </Strong>{d.rationale}</Text>}
        {d.revisitWhen && <Text><Strong>Revisit if: </Strong>{d.revisitWhen}</Text>}
        {d.quote && (
          <Box xcss={quoteBox}><Text><Em>“{d.quote}”</Em></Text></Box>
        )}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {src ? <Link href={src.url} openNewTab>{src.title} · v{d.lastVerifiedVersion || src.version}</Link> : <Text><Em>No source page</Em></Text>}
          {d.lastVerifiedAt && <Text>checked {fmt(d.lastVerifiedAt)}</Text>}
          <Tag text={`via ${ORIGIN[d.origin] || d.origin}`} />
        </Inline>
        {d.status === 'needs-review' && (
          <SectionMessage appearance="warning" title="The source changed">
            <Text>{d.reviewReason}</Text>
            <Text>Open the page. If the sentence is back, choose Still valid. If the decision changed, use Edit to quote the new sentence, or mark it superseded.</Text>
          </SectionMessage>
        )}
        <ButtonGroup>
          {d.status === 'proposed' && <Button appearance="primary" isDisabled={busy} onClick={() => onAct(d.id, 'approve')}>Approve</Button>}
          {d.status === 'proposed' && <Button isDisabled={busy} onClick={() => onAct(d.id, 'dismiss')}>Dismiss</Button>}
          {d.status === 'needs-review' && <Button appearance="primary" isDisabled={busy} onClick={() => onAct(d.id, 'reconfirm')}>Still valid</Button>}
          {(d.status === 'needs-review' || d.status === 'active') && <Button isDisabled={busy} onClick={() => onAct(d.id, 'supersede')}>Superseded</Button>}
          {d.status === 'superseded' && <Button isDisabled={busy} onClick={() => onAct(d.id, 'reopen')}>Reopen</Button>}
          {d.status !== 'dismissed' && <Button appearance="subtle" isDisabled={busy} onClick={() => onEdit(d)}>Edit</Button>}
        </ButtonGroup>
      </Stack>
    </Box>
  );
}

function App() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [url, setUrl] = useState('');
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({});
  const [showOld, setShowOld] = useState(false);

  const load = useCallback(async () => { setState(await invoke('state')); }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, okText) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); if (r && r.ok === false) setMsg({ type: 'error', text: r.error }); else if (okText) setMsg({ type: 'success', text: typeof okText === 'function' ? okText(r) : okText }); await load(); }
    catch (e) { setMsg({ type: 'error', text: 'Something went wrong. Please try again.' }); }
    setBusy(false);
  };

  if (!state) return <Spinner label="Loading decisions" />;
  const { sources, decisions, counts } = state;
  const current = decisions.filter(d => d.status !== 'superseded');
  const old = decisions.filter(d => d.status === 'superseded');

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance="success">{counts.active || 0} active</Lozenge>
        <Lozenge appearance="new">{counts.proposed || 0} proposed</Lozenge>
        {counts['needs-review'] > 0 && <Lozenge appearance="moved" isBold>{counts['needs-review']} need review</Lozenge>}
      </Inline>

      {msg && <SectionMessage appearance={msg.type === 'error' ? 'error' : 'success'}><Text>{msg.text}</Text></SectionMessage>}

      {counts['needs-review'] > 0 && (
        <SectionMessage appearance="warning" title="A source document changed">
          <Text>{counts['needs-review']} decision(s) quote a sentence that is no longer in its Confluence page. Check them before you rely on them.</Text>
        </SectionMessage>
      )}

      <Stack space="space.100">
        <Heading size="xsmall">Sources</Heading>
        {sources.length === 0 && <Text>No design docs yet. Paste a Confluence page link below, or use Jira's “Link Confluence page”.</Text>}
        {sources.map(s => (
          <Inline key={s.pageId} space="space.100" alignBlock="center" shouldWrap>
            {s.hidden ? <Text><Em>A page you cannot open</Em></Text> : <Link href={s.url} openNewTab>{s.title || `Page ${s.pageId}`}</Link>}
            <Tag text={s.via === 'jira-link' ? 'linked in Jira' : 'attached'} />
            {s.via !== 'jira-link' && <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => run(() => invoke('removeSource', { pageId: s.pageId }))}>Remove</Button>}
          </Inline>
        ))}
        <Inline space="space.100" alignBlock="center">
          <Box xcss={xcss({ flexGrow: 1 })}><Textfield placeholder="https://your-site.atlassian.net/wiki/spaces/…/pages/123/…" value={url} onChange={e => setUrl(e.target.value)} /></Box>
          <Button isDisabled={busy || !url} onClick={() => run(async () => { const r = await invoke('addSource', { url }); if (r.ok) setUrl(''); return r; }, r => `Attached “${r.page.title}”.`)}>Attach</Button>
        </Inline>
      </Stack>

      <Inline space="space.100" shouldWrap>
        <Tooltip content="Reads the source pages and proposes sentences that state a decision. Nothing is kept until you approve it.">
          <LoadingButton appearance="primary" isLoading={busy} isDisabled={!sources.length} onClick={() => run(() => invoke('scan'), r => r.added ? `Found ${r.added} new candidate(s). Approve the ones that are real decisions.` : (r.unreadable && r.unreadable.length ? `Could not read: ${r.unreadable.join(', ')}. Check that you can open the page in Confluence.` : 'No new decision sentences found. Try asking the Decision Keeper agent in Rovo, or add one by hand.'))}>Find decisions</LoadingButton>
        </Tooltip>
        <Tooltip content="Compares every quoted sentence with the current version of its page.">
          <Button isDisabled={busy || !decisions.length} onClick={() => run(() => invoke('recheck'), r => [r.flagged ? `${r.flagged} decision(s) newly flagged for review.` : '', `${r.checked} checked against the current page.`, r.unverified ? `${r.unverified} could not be checked (no access or a temporary error); nothing was changed for them.` : '', r.needsReview ? `${r.needsReview} need review in total.` : ''].filter(Boolean).join(' '))}>Re-check sources</Button>
        </Tooltip>
        <Button appearance="subtle" isDisabled={busy} onClick={() => { setForm({}); setAdding(true); }}>Add a decision</Button>
      </Inline>

      {current.length === 0 && (
        <Text>No decisions recorded yet. Attach the design doc and press <Strong>Find decisions</Strong>, or ask <Strong>Decision Keeper</Strong> in Rovo: “Extract the decisions for this issue”.</Text>
      )}
      {current.map(d => <Decision key={d.id} d={d} busy={busy} onAct={(id, action) => run(() => invoke('act', { id, action }))} onEdit={x => { setEditing({ id: x.id, title: x.title, rationale: x.rationale, revisitWhen: x.revisitWhen, quote: x.quote, source: x.source }); }} />)}

      {old.length > 0 && <Button appearance="subtle" onClick={() => setShowOld(!showOld)}>{showOld ? 'Hide' : 'Show'} {old.length} superseded</Button>}
      {showOld && old.map(d => <Decision key={d.id} d={d} busy={busy} onAct={(id, action) => run(() => invoke('act', { id, action }))} onEdit={() => {}} />)}

      <ModalTransition>
        {editing && (
          <Modal onClose={() => setEditing(null)}>
            <ModalHeader><ModalTitle>Edit decision</ModalTitle></ModalHeader>
            <ModalBody>
              <Stack space="space.100">
                <Label labelFor="t">Decision</Label>
                <TextArea id="t" value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} />
                <Label labelFor="r">Why</Label>
                <TextArea id="r" value={editing.rationale} onChange={e => setEditing({ ...editing, rationale: e.target.value })} />
                <Label labelFor="v">Revisit if</Label>
                <Textfield id="v" value={editing.revisitWhen} onChange={e => setEditing({ ...editing, revisitWhen: e.target.value })} />
                {editing.source && <Label labelFor="eq">Quote (copy one sentence from the current page exactly)</Label>}
                {editing.source && <TextArea id="eq" value={editing.quote || ''} onChange={e => setEditing({ ...editing, quote: e.target.value })} />}
                <Text><Em>The quoted source sentence cannot be edited: it is the evidence we re-check.</Em></Text>
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setEditing(null)}>Cancel</Button>
              <Button appearance="primary" onClick={() => { const e = editing; setEditing(null); run(() => invoke('edit', { id: e.id, patch: { title: e.title, rationale: e.rationale, revisitWhen: e.revisitWhen, quote: e.quote } }), 'Saved.'); }}>Save</Button>
            </ModalFooter>
          </Modal>
        )}
        {adding && (
          <Modal onClose={() => setAdding(false)}>
            <ModalHeader><ModalTitle>Add a decision</ModalTitle></ModalHeader>
            <ModalBody>
              <Stack space="space.100">
                <Label labelFor="nd">Decision</Label>
                <TextArea id="nd" placeholder="We retry failed card payments 3 times with backoff." value={form.decision || ''} onChange={e => setForm({ ...form, decision: e.target.value })} />
                <Label labelFor="nw">Why</Label>
                <TextArea id="nw" value={form.rationale || ''} onChange={e => setForm({ ...form, rationale: e.target.value })} />
                <Label labelFor="nr">Revisit if (optional)</Label>
                <Textfield id="nr" value={form.revisitWhen || ''} onChange={e => setForm({ ...form, revisitWhen: e.target.value })} />
                <Label labelFor="ns">Source page link (optional)</Label>
                <Textfield id="ns" value={form.sourceUrl || ''} onChange={e => setForm({ ...form, sourceUrl: e.target.value })} />
                <Label labelFor="nq">Exact sentence from that page (optional, re-checked when the page changes)</Label>
                <TextArea id="nq" value={form.quote || ''} onChange={e => setForm({ ...form, quote: e.target.value })} />
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setAdding(false)}>Cancel</Button>
              <Button appearance="primary" onClick={() => { const f = form; setAdding(false); run(() => invoke('addManual', f), 'Decision recorded.'); }}>Add</Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
