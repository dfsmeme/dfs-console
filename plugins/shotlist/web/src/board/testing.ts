import type { MotionView, ShotListState, ShotView } from '../../../shared/api'

export function shot(
  id: string,
  number: number,
  lines: string[],
  panels: string[],
  extra: Partial<ShotView> = {},
): ShotView {
  return {
    id,
    number,
    version: 1,
    by: 'agent',
    at: 0,
    lines,
    seconds: lines.length ? null : 2,
    voiceSeconds: null,
    fragments: lines.map((id) => ({ l1: '第一句。', l2: '第二句，', l3: '第三句。' })[id] ?? id),
    estimated: false,
    panels,
    panelSeconds: panels.map(() => 1),
    lineState: null,
    hasHtml: true,
    frame: 'k',
    refs: [],
    versions: 1,
    motions: [],
    blocks: null,
    unread: null,
    ...extra,
  }
}

export function motion(id: string, from: number, to: number | null, extra: Partial<MotionView> = {}): MotionView {
  return {
    id,
    version: 1,
    by: 'agent',
    at: 0,
    from: `s${from}`,
    to: `s${to ?? from}`,
    span: to === null ? null : { from: from - 1, to: to - 1 },
    text: `${id} 的文字`,
    effect: null,
    versions: 1,
    unread: null,
    ...extra,
  }
}

export function board(): ShotListState {
  return {
    projectId: 'prj',
    readOnlyReason: null,
    storyboardProblem: null,
    revision: 1,
    stamp: 1,
    version: 1,
    width: 1080,
    height: 1920,
    panels: [
      { id: 'p1', number: 1, name: '开场' },
      { id: 'p2', number: 2, name: '' },
    ],
    script: [
      { id: 'l1', text: '第一句。', panel: 'p1', take: null },
      { id: 'l2', text: '第二句，', panel: 'p1', take: null },
      { id: 'l3', text: '第三句。', panel: 'p2', take: null },
      { id: 'l4', text: '第四句。', panel: 'p2', take: null },
    ],
    emptyPanels: [],
    uncovered: ['l4'],
    shots: [
      shot('s1', 1, ['l1'], ['p1'], { motions: ['m1'] }),
      shot('s2', 2, ['l2', 'l3'], ['p1', 'p2'], { motions: ['m1'] }),
      shot('s3', 3, [], [], { hasHtml: false, lineState: { lost: ['lx'], broken: null } }),
    ],
    motions: [motion('m1', 1, 2), motion('m2', 3, null)],
    seams: [
      { after: 's1', before: 's2', motions: ['m1'], relay: { kind: 'linked', names: ['卡'] } },
      { after: 's2', before: 's3', motions: [], relay: { kind: 'noFrame', names: [] } },
    ],
    relayProblem: null,
    engine: { project: null, problem: null },
    libraryError: null,
    owner: { undo: null, context: null, through: 0 },
  }
}
