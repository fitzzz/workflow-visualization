export type WorkflowTone =
  | 'neutral'
  | 'anchor'
  | 'internal'
  | 'external'
  | 'decision'
  | 'positive'
  | 'fast'
  | 'negative'
  | 'judgment';

export type WorkflowStatusState =
  | 'live'
  | 'pilot'
  | 'shadow'
  | 'paused'
  | 'draft'
  | 'closed'
  | 'readonly';

export type ActorKind = 'internal' | 'external' | 'human' | 'schedule';
export type ViewLayoutMode = 'hub' | 'flow' | 'tiers' | 'topology';
export type ViewDirection = 'TB' | 'LR';
export type ZoneKind = 'stage' | 'boundary' | 'lane';
export type ZoneBorder = 'solid' | 'dashed' | 'none';
export type ZoneArrange = 'flow' | 'row' | 'column' | 'tracks';
export type ZonePlacement = 'stack' | 'beside';
export type ZoneColumn = 'left' | 'center' | 'right';
export type ZoneSurface = 'default' | 'focal';
export type ZoneHue =
  | 'sapphire'
  | 'indigo'
  | 'emerald'
  | 'burgundy'
  | 'amber'
  | 'slate'
  | 'obsidian';

export type NodeKind =
  | 'hub'
  | 'group'
  | 'unit'
  | 'trigger'
  | 'step'
  | 'decision'
  | 'ensemble'
  | 'outcome'
  | 'terminal'
  | 'portal'
  | 'routine';

export type NodeBorder = 'plain' | 'strong' | 'dashed' | 'dotted';
export type QuorumMode = 'all' | 'majority' | 'any';
export type NotifyMode = 'silent' | 'brief' | 'alert' | 'summary';
export type EdgeKind = 'flow' | 'branch' | 'handoff' | 'return' | 'fallback' | 'loop' | 'relation';
export type EdgeStyle = 'solid' | 'dashed' | 'dotted';
export type EdgeVisibility = 'always' | 'active';
export type PortHint = 'auto' | 'east' | 'south' | 'north' | 'west';
export type BusKind = 'splitter' | 'collector' | 'outcome-bar' | 'manifold';
export type IntersectionDirection = 'inbound' | 'outbound' | 'bidirectional';
export type StripKind = 'control' | 'safety' | 'notice';
export type KpiUnit = 'count' | 'percent' | 'currency' | 'duration' | 'rate' | 'state';
export type KpiGoodDirection = 'up' | 'down' | 'band';
export type ControlKind = 'stop-resume' | 'mode-switch' | 'replay';
export type SizeClass = 'compact' | 'regular' | 'wide';

export interface WorkflowActorV1 {
  label: string;
  kind: ActorKind;
  tone?: WorkflowTone;
}

export interface WorkflowStatusV1 {
  label: string;
  state: WorkflowStatusState;
}

export interface WorkflowTabV1 {
  id: string;
  label: string;
  view_id: string;
}

export interface SourceBindingV1 {
  path: string;
  symbol?: string;
  constant?: string;
  equals?: string | number | boolean;
}

export interface DetailRuleV1 {
  label: string;
  ref?: string;
  binds?: string;
}

export interface DetailFactV1 {
  label: string;
  value: string;
}

export interface DetailLinkV1 {
  label: string;
  ref: string;
}

export interface WorkflowDetailV1 {
  summary?: string;
  bullets?: string[];
  rules?: DetailRuleV1[];
  fallback?: string;
  effects?: string[];
  facts?: DetailFactV1[];
  links?: DetailLinkV1[];
  source?: SourceBindingV1[];
}

export interface NodeInlineFallbackV1 {
  label: string;
  summary: string;
}

export interface NodeGuardsV1 {
  label: string;
  items: string[];
}

export interface NodeDrillToV1 {
  target: string;
  view_id?: string;
  focus_node_id?: string;
  presentation?: 'replace' | 'split';
}

export interface NodeChangeMarkV1 {
  kind: 'added' | 'updated';
  explanation: string;
  ref_id?: string;
}

export interface WorkflowZoneV1 {
  id: string;
  kind: ZoneKind;
  label: string;
  note?: string;
  actor?: string;
  tone?: WorkflowTone;
  border?: ZoneBorder;
  arrange?: ZoneArrange;
  placement?: ZonePlacement;
  beside_zone_id?: string;
  column?: ZoneColumn;
  surface?: ZoneSurface;
  hue?: ZoneHue;
  order?: number;
}

export type NodePresentation = 'illustration' | 'schedule' | 'link' | 'incoming' | 'description';

export interface WorkflowNodeV1 {
  id: string;
  was?: string[];
  entity_id?: string;
  kind: NodeKind;
  zone_id?: string;
  actor?: string;
  tone?: WorkflowTone;
  border?: NodeBorder;
  standby?: boolean;
  label: string;
  summary?: string;
  schedule?: string;
  badges?: string[];
  visual_key?: string;
  presentation?: NodePresentation;
  /** Local image data, rendered only in an inert image element. */
  artwork?: string;
  /** Nameplate suffix or the linked workflow title. */
  caption?: string;
  hue?: ZoneHue;
  members?: string[];
  quorum?: QuorumMode;
  inline_fallback?: NodeInlineFallbackV1;
  guards?: NodeGuardsV1;
  notify?: NotifyMode;
  metric_id?: string;
  binds?: string;
  drill_to?: NodeDrillToV1;
  change_mark?: NodeChangeMarkV1;
  detail?: WorkflowDetailV1;
}

export interface WorkflowEdgeV1 {
  id: string;
  from: string;
  to: string;
  kind?: EdgeKind;
  label?: string;
  tone?: WorkflowTone;
  style?: EdgeStyle;
  visibility?: EdgeVisibility;
  port_hint?: PortHint;
  bidirectional?: boolean;
  detail?: {
    summary?: string;
    contract?: string;
  };
}

export interface WorkflowBusTargetV1 {
  id: string;
  label?: string;
  tone?: WorkflowTone;
}

export interface WorkflowBusV1 {
  id: string;
  kind: BusKind;
  sources: string[];
  targets: WorkflowBusTargetV1[];
  trunk_label?: string;
  tone?: WorkflowTone;
}

export interface WorkflowIntersectionV1 {
  id: string;
  direction: IntersectionDirection;
  local_node_id: string;
  signal: string;
  remote_ref: string;
  remote_group_label: string;
  remote_unit_label: string;
  label: string;
  tone?: WorkflowTone;
  detail?: WorkflowDetailV1;
}

export interface WorkflowStripItemV1 {
  id: string;
  label: string;
  summary?: string;
  trigger?: string;
  recovery?: string;
  targets?: string[];
  binds?: string;
  detail?: WorkflowDetailV1;
}

export interface WorkflowStripV1 {
  id: string;
  kind: StripKind;
  label: string;
  summary?: string;
  cadence?: string;
  zone_id?: string;
  tone?: WorkflowTone;
  items?: WorkflowStripItemV1[];
  detail?: WorkflowDetailV1;
}

export interface WorkflowPanelKpiV1 {
  id: string;
  label: string;
  unit: KpiUnit;
  window?: string;
  good?: KpiGoodDirection;
  floor?: string | number;
  ceiling?: string | number;
  targets?: string[];
  default_display?: string;
}

export interface WorkflowPanelControlV1 {
  id: string;
  kind: ControlKind;
  label: string;
  confirm_prompt: string;
  targets?: string[];
}

export interface WorkflowPanelLimitV1 {
  id: string;
  label: string;
  unit: string;
  default_value?: string;
  targets?: string[];
}

export interface WorkflowPanelV1 {
  slot: string;
  entity_ref: string;
  default_canvas_ratio?: number;
  tabs?: Array<{ id: string; label: string }>;
  kpis: WorkflowPanelKpiV1[];
  controls?: WorkflowPanelControlV1[];
  limits?: WorkflowPanelLimitV1[];
  rule_scope?: string;
}

export interface WorkflowExampleV1 {
  id: string;
  label: string;
  summary?: string;
  batches: string[][];
}

export interface WorkflowSyncParityV1 {
  file: string;
  symbol: string;
  node_kind: 'outcome' | 'step' | 'decision' | 'unit';
}

export interface WorkflowSyncV1 {
  sources: string[];
  inventory_cmd?: string;
  parity?: WorkflowSyncParityV1[];
}

export interface WorkflowViewV1 {
  id: string;
  title: string;
  summary?: string;
  layout: ViewLayoutMode;
  direction?: ViewDirection;
  center_node_id?: string;
  zones?: WorkflowZoneV1[];
  nodes: WorkflowNodeV1[];
  edges: WorkflowEdgeV1[];
  buses?: WorkflowBusV1[];
  intersections?: WorkflowIntersectionV1[];
  strips?: WorkflowStripV1[];
  panel?: WorkflowPanelV1;
  examples?: WorkflowExampleV1[];
}

export interface WorkflowDocumentV1 {
  schema_version: 'workflow.v1';
  id: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  status?: WorkflowStatusV1;
  cadence?: string;
  actors?: Record<string, WorkflowActorV1>;
  root_view: string;
  views: Record<string, WorkflowViewV1>;
  tabs?: WorkflowTabV1[];
  sync?: WorkflowSyncV1;
  ext?: Record<string, unknown>;
}

export interface LiveSignal {
  id: string;
  from: string;
  to: string;
  label?: string;
  tone?: WorkflowTone;
  style?: EdgeStyle;
  bidirectional?: boolean;
}

export interface LiveState {
  at: string;
  nodes?: Record<
    string,
    { status?: 'ok' | 'warn' | 'down' | 'paused' | 'off'; badge?: string; pulse?: boolean }
  >;
  edges?: Record<string, { active?: boolean; blocked?: boolean }>;
  signals?: LiveSignal[];
  strips?: Record<string, { status: 'armed' | 'tripped' | 'off' }>;
  kpis?: Record<
    string,
    { value: number | string; delta?: string; status?: 'ok' | 'warn' | 'bad'; unavailable?: boolean }
  >;
  trust?: {
    state: 'verified' | 'stale' | 'unchecked';
    commit?: string;
    checked_at?: string;
    changed_files?: number;
  };
}

export interface ValidationIssue {
  code: string;
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface SemanticChange {
  kind:
    | 'view-added'
    | 'view-removed'
    | 'node-added'
    | 'node-removed'
    | 'node-renamed'
    | 'node-updated'
    | 'edge-added'
    | 'edge-removed'
    | 'edge-updated'
    | 'bus-added'
    | 'bus-removed'
    | 'strip-added'
    | 'strip-removed'
    | 'intersection-added'
    | 'intersection-removed';
  viewId: string;
  id: string;
  previousId?: string;
  summary: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface PlacedZone {
  id: string;
  zone: WorkflowZoneV1;
  rect: Rect;
  headerHeight: number;
}

export interface PlacedGuard {
  hostNodeId: string;
  label: string;
  items: string[];
  rect: Rect;
}

export interface PlacedNode {
  id: string;
  node: WorkflowNodeV1;
  rect: Rect;
  cx: number;
  cy: number;
  isPortal?: boolean;
  portalMeta?: {
    direction: IntersectionDirection;
    remoteRef: string;
    remoteGroupLabel: string;
    remoteUnitLabel: string;
    intersections: WorkflowIntersectionV1[];
    bundledCount?: number;
  };
}

export interface PlacedStrip {
  id: string;
  strip: WorkflowStripV1;
  rect: Rect;
}

export interface RoutedEdgeLabel {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tone: WorkflowTone;
}

export interface RoutedEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  tone: WorkflowTone;
  style: EdgeStyle;
  visibility?: EdgeVisibility;
  liveSignal?: boolean;
  bidirectional?: boolean;
  points: Point[];
  svgPath: string;
  label?: RoutedEdgeLabel;
  sourceEdge?: WorkflowEdgeV1;
  busId?: string;
  intersectionId?: string;
  crossesBoundary?: boolean;
  crossingPoint?: Point;
}

export interface LayoutScene {
  view: WorkflowViewV1;
  sizeClass: SizeClass;
  bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
  centerOrigin: Point | null;
  zones: PlacedZone[];
  nodes: PlacedNode[];
  guards: PlacedGuard[];
  strips: PlacedStrip[];
  edges: RoutedEdge[];
  globalStrips: WorkflowStripV1[];
}

export interface LayoutReport {
  width: number;
  height: number;
  nodeCount: number;
  edgeCount: number;
  crossings: number;
  wiresThroughNodes: number;
  overlappingSegments: number;
  microJogs: number;
  zoneBorderGrazes: number;
  bends: number;
  centerErrorPx: number;
}

export interface CameraState {
  tx: number;
  ty: number;
  scale: number;
}

export interface NavCrumb {
  docId: string;
  viewId: string;
  label: string;
}

export interface WorkflowCatalog {
  docs: Map<string, WorkflowDocumentV1>;
  order: string[];
  entityIndex: Map<string, { docId: string; viewId: string; nodeId: string }[]>;
  resolveTarget(
    target: string,
    fallbackDocId?: string
  ): { docId: string; viewId: string; focusNodeId?: string } | null;
}

export interface PanelSlotContext {
  container: HTMLElement;
  doc: WorkflowDocumentV1;
  view: WorkflowViewV1;
  panel: WorkflowPanelV1;
  live?: LiveState;
  selectedNodeId: string | null;
  onHighlight: (nodeIds: string[] | null) => void;
  onAction: (evt: { controlId: string; kind: string; entityRef: string; confirmed: boolean }) => void;
}

export interface PanelSlotHandle {
  update(next: {
    doc: WorkflowDocumentV1;
    view: WorkflowViewV1;
    panel: WorkflowPanelV1;
    live?: LiveState;
    selectedNodeId: string | null;
  }): void;
  destroy(): void;
}

export interface MountOptions {
  document?: WorkflowDocumentV1;
  catalog?: WorkflowDocumentV1[];
  initialDocId?: string;
  initialViewId?: string;
  live?: LiveState;
  interaction?: 'full' | 'guarded' | 'static';
  wheelMode?: 'zoom' | 'auto';
  theme?: 'light' | 'dark' | 'auto';
  splitView?: boolean;
  showToolbar?: boolean;
  showBreadcrumbs?: boolean;
  showLegend?: boolean;
  resolveRef?: (ref: string) => { href?: string; label?: string } | null;
  getNodeAttributes?: (node: WorkflowNodeV1) => Record<string, string>;
  slots?: {
    renderNodeVisual?: (node: WorkflowNodeV1, el: HTMLElement) => void | (() => void);
    renderPanel?: (ctx: PanelSlotContext) => PanelSlotHandle;
    renderDetailExtras?: (node: WorkflowNodeV1, el: HTMLElement) => void;
  };
  onNavigate?: (evt: {
    docId: string;
    viewId: string;
    focusNodeId?: string;
    stack: NavCrumb[];
  }) => void;
  onSelect?: (evt: { nodeId: string | null; node: WorkflowNodeV1 | null }) => void;
  onNodeLongPress?: (evt: { nodeId: string; anchor: string; label: string }) => void;
  onAction?: (evt: {
    controlId: string;
    kind: string;
    entityRef: string;
    confirmed: boolean;
  }) => void;
  onOpenRef?: (evt: { ref: string; nodeId?: string }) => void;
  onCameraChange?: (camera: CameraState) => void;
}

export interface WorkflowViewerController {
  setDocument(doc: WorkflowDocumentV1, viewId?: string): void;
  setCatalog(docs: WorkflowDocumentV1[], initialDocId?: string, initialViewId?: string): void;
  setView(
    docId: string,
    viewId?: string,
    opts?: { focusNodeId?: string; pushHistory?: boolean }
  ): void;
  goBack(): boolean;
  setLive(live: LiveState): void;
  setTheme(theme: 'light' | 'dark' | 'auto'): void;
  select(nodeId: string | null): void;
  centerOn(nodeId: string, animate?: boolean): void;
  fit(animate?: boolean): void;
  zoomBy(factor: number): void;
  highlight(ids: string[] | null): void;
  traceOutcome(nodeId: string | null): void;
  playExample(exampleId: string | null): void;
  getState(): {
    docId: string;
    viewId: string;
    camera: CameraState;
    scene: LayoutScene;
    report: LayoutReport;
  };
  destroy(): void;
}
