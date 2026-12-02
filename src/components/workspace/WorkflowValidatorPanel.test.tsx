// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildWorkflowValidator } from '../../lib/workflowValidator';
import type { AppEdge, AppNode } from '../../types';
import { WorkflowValidatorPanel } from './WorkflowValidatorPanel';

const nodesForReview = (status: 'pending' | 'approved'): AppNode[] => [
  { id: 'source', type: 'input', position: { x: 0, y: 0 }, data: { title: 'Source', description: '', content: 'Source text', status: 'complete' } },
  { id: 'review', type: 'review', position: { x: 0, y: 0 }, data: { title: 'Editorial review', description: '', content: 'Review source', status, reviewRequired: true } },
  { id: 'output', type: 'output', position: { x: 0, y: 0 }, data: { title: 'Output', description: '', content: 'Draft text', status: 'complete' } },
];
const edges: AppEdge[] = [
  { id: 'source-review', source: 'source', target: 'review' },
  { id: 'review-output', source: 'review', target: 'output' },
];

const renderResult = (nodes: AppNode[], connections: AppEdge[]) => {
  const container = document.createElement('div');
  const result = buildWorkflowValidator(nodes, connections);
  container.innerHTML = renderToStaticMarkup(<WorkflowValidatorPanel result={result} onClose={() => undefined} />);
  return container.querySelector('[role="region"][aria-label="Validation results"]')!;
};

describe('Workflow Validator panel', () => {
  it('shows an actionable approval blocker, then reports readiness for the approved graph', () => {
    const pending = renderResult(nodesForReview('pending'), edges);
    expect(pending.textContent).toContain('Export ReadinessNeeds Review');
    expect(pending.textContent).toContain('Human approval pending');
    expect(pending.textContent).toContain('Suggested fix:');

    const approved = renderResult(nodesForReview('approved'), edges);
    expect(approved.textContent).toContain('Export ReadinessReady');
    expect(approved.textContent).toContain('No blocking issues found');
    expect(approved.textContent).not.toContain('Suggested fix:');
  });

  it('gives users of an empty workspace a first step instead of an empty walkthrough', () => {
    const empty = renderResult([], []);
    expect(empty.textContent).toContain('Export ReadinessIncomplete');
    expect(empty.textContent).toContain('Add workflow nodes to produce a walkthrough.');
  });
});
