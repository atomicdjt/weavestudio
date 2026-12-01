import { useCallback, useEffect, useRef } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type NodeTypes,
  type ReactFlowInstance,
  type Viewport,
} from '@xyflow/react';

import { nodeTypes } from './nodes/nodeTypes';
import type { AppEdge, AppNode, NodeType } from '../../types';
import { createId } from '../../lib/ids';

/**
 * State ownership:
 * - Parent (WorkspacePage) is authoritative for workspace document nodes/edges data and inspector selection.
 * - Canvas holds React Flow interaction state and syncs from parent when `graphEpoch` changes.
 * - Approval-status invalidation is also reconciled directly from parent state so a deferred
 *   parent epoch bump cannot leave stale approved state rendered in the canvas.
 * - Viewport is preserved across ordinary updates; fitView only on first mount of a workspace.
 * - Do NOT remount this tree for source apply / node data edits — bump graphEpoch instead.
 */
interface WorkflowCanvasProps {
  nodes: AppNode[];
  edges: AppEdge[];
  /** Bump when parent applies an external graph replacement (not every keystroke). */
  graphEpoch: number;
  workspaceId: string;
  onNodesChange: (nodes: AppNode[], historyGroup?: string) => void;
  onEdgesChange: (edges: AppEdge[]) => void;
  onNodeSelect: (node: AppNode | null) => void;
  onViewportChange?: (viewport: Viewport) => void;
  initialViewport?: { x: number; y: number; zoom: number };
}

const getDefaultNodeData = (type: NodeType): AppNode['data'] => {
  if (type === 'aiAssist') {
    return {
      title: 'New AI Assist Blueprint',
      description: 'Optional BYOK AI step. Live network calls require explicit consent.',
      content: 'Optional blueprint. Edit it locally, or explicitly confirm an OpenAI/Gemini request.',
      status: 'pending',
      promptInstruction: '',
      expectedInput: '',
      expectedOutput: '',
      providerNote: 'OpenAI/Gemini require a user-supplied API key. Keys stay in tab memory; every request requires consent.',
      reviewRequired: true,
    };
  }

  return {
    title: `New ${type.charAt(0).toUpperCase()}${type.slice(1)}`,
    description: '',
    content: '',
    status: 'pending',
    ...(type === 'review' ? { reviewRequired: true } : {}),
  };
};

// Each side used 10% of the viewport with the v12 padding value of 0.25.
const workspaceFitPadding = '10%';

const WorkflowCanvasInner = ({
  nodes: parentNodes,
  edges: parentEdges,
  graphEpoch,
  workspaceId,
  onNodesChange,
  onEdgesChange,
  onNodeSelect,
  onViewportChange,
  initialViewport,
}: WorkflowCanvasProps) => {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const rfInstanceRef = useRef<ReactFlowInstance<AppNode, AppEdge> | null>(null);
  const lastEpochRef = useRef<number | null>(null);
  const lastWorkspaceIdRef = useRef<string | null>(null);
  const applyingExternalRef = useRef(false);

  const [nodes, setNodes, onNodesChangeInternal] = useNodesState<AppNode>(parentNodes);
  const dragSession = useRef(0);
  const dragging = useRef(false);
  const interactionGroup = useRef<string | undefined>(undefined);
  const [edges, setEdges, onEdgesChangeInternal] = useEdgesState<AppEdge>(parentEdges);

  const onNodesChangeRef = useRef(onNodesChange);
  onNodesChangeRef.current = onNodesChange;
  const onEdgesChangeRef = useRef(onEdgesChange);
  onEdgesChangeRef.current = onEdgesChange;

  // Push interaction updates upward (skip while applying external graph)
  useEffect(() => {
    if (applyingExternalRef.current) return;
    onNodesChangeRef.current(nodes, interactionGroup.current);
  }, [nodes]);

  useEffect(() => {
    if (applyingExternalRef.current) return;
    onEdgesChangeRef.current(edges);
  }, [edges]);

  // External graph sync without remount — only when epoch/workspace changes (not every parent render)
  useEffect(() => {
    const workspaceChanged = lastWorkspaceIdRef.current !== workspaceId;
    const epochChanged = lastEpochRef.current !== graphEpoch;

    if (!workspaceChanged && !epochChanged && lastEpochRef.current !== null) {
      return;
    }

    applyingExternalRef.current = true;
    setNodes(structuredClone(parentNodes));
    setEdges(structuredClone(parentEdges));
    lastEpochRef.current = graphEpoch;
    lastWorkspaceIdRef.current = workspaceId;

    // fitView only when switching workspace, not on every source apply
    if (workspaceChanged && rfInstanceRef.current) {
      requestAnimationFrame(() => {
        rfInstanceRef.current?.fitView({ padding: workspaceFitPadding });
        applyingExternalRef.current = false;
      });
    } else {
      requestAnimationFrame(() => {
        applyingExternalRef.current = false;
      });
    }
    // parentNodes/parentEdges read from the render that bumped graphEpoch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphEpoch, workspaceId, setNodes, setEdges]);

  // Approval invalidation is correctness-sensitive and must not rely solely on the timing of
  // a parent graphEpoch update. Reconcile a parent-owned status change by node id directly.
  // This is deliberately status-scoped so ordinary position/selection interaction remains local
  // until the normal epoch synchronization boundary is crossed.
  useEffect(() => {
    const localStatusById = new Map(nodes.map((node) => [node.id, node.data.status]));
    const approvalStatusChanged = parentNodes.some(
      (node) => localStatusById.has(node.id) && localStatusById.get(node.id) !== node.data.status,
    );

    if (!approvalStatusChanged) return;

    applyingExternalRef.current = true;
    setNodes(structuredClone(parentNodes));
    requestAnimationFrame(() => {
      applyingExternalRef.current = false;
    });
  }, [nodes, parentNodes, setNodes]);

  const onConnect = useCallback(
    (params: Connection | Edge) => setEdges((current) => addEdge(params, current)),
    [setEdges],
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      if (!reactFlowWrapper.current || !rfInstanceRef.current) return;

      const type = event.dataTransfer.getData('application/reactflow') as NodeType;
      if (!type) return;

      const position = rfInstanceRef.current.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const newNode: AppNode = {
        id: createId('node'),
        type,
        position,
        data: getDefaultNodeData(type),
      };

      setNodes((current) => [...current, newNode]);
    },
    [setNodes],
  );

  return (
    <div className="w-full h-full" ref={reactFlowWrapper} data-testid="workflow-canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={(changes) => {
          const positions = changes.getByType('position');
          if (positions.length) {
            if (!dragging.current) dragSession.current++;
            interactionGroup.current = `drag:canvas:${dragSession.current}`;
            dragging.current = positions.some((change) => change.dragging);
          } else interactionGroup.current = undefined;
          onNodesChangeInternal(changes);
        }}
        onEdgesChange={onEdgesChangeInternal}
        onConnect={onConnect}
        onInit={(instance) => {
          rfInstanceRef.current = instance;
          if (initialViewport) {
            instance.setViewport(initialViewport);
          } else {
            instance.fitView({ padding: workspaceFitPadding });
          }
        }}
        onMoveEnd={(_, viewport) => onViewportChange?.(viewport)}
        onDrop={onDrop}
        onDragOver={onDragOver}
        nodeTypes={nodeTypes as NodeTypes}
        onNodeClick={(_, node) => onNodeSelect(node)}
        onPaneClick={() => onNodeSelect(null)}
        proOptions={{ hideAttribution: true }}
        className="bg-canvas"
        minZoom={0.15}
        maxZoom={2}
        elevateEdgesOnSelect={false}
        defaultViewport={initialViewport}
      >
        <Background color="#27272a" gap={20} />
        <Controls className="bg-panel border-border fill-gray-400" />
        <MiniMap ariaLabel="Workflow minimap" className="hidden md:block" nodeColor="#3b82f6" />
      </ReactFlow>
    </div>
  );
};

/** Stable provider — never key-remount for ordinary edits */
export const WorkflowCanvas = (props: WorkflowCanvasProps) => (
  <ReactFlowProvider>
    <WorkflowCanvasInner {...props} />
  </ReactFlowProvider>
);
