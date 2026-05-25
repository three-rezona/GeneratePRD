import React, { useState, useEffect, useReducer } from 'react';
import {
  Check, X, MessageSquare, ChevronRight,
  AlertTriangle, ArrowRight, FileText,
  Download, Image as ImageIcon, CheckCircle2, Circle,
  CircleDot, Send, Sparkles, Info, GitBranch, Layers, Quote, Undo2, Redo2,
  LayoutGrid, ArrowUpRight,
} from 'lucide-react';

// ============== Mock Data ==============

const SECTIONS = [
  { id: 's1', num: 1, title: '钱包主页', status: 'done', total: 5, done: 5 },
  { id: 's2', num: 2, title: '充值页面', status: 'done', total: 3, done: 3 },
  { id: 's3', num: 3, title: '作者打赏', status: 'active', total: 8, done: 0 },
  { id: 's4', num: 4, title: '流水通知', status: 'pending', total: 2, done: 0 },
  { id: 's5', num: 5, title: '其他特殊逻辑', status: 'pending', total: 3, done: 0 },
  { id: 's6', num: 6, title: '内容打赏', status: 'pending', total: 1, done: 0, fullOut: true },
  { id: 's7', num: 7, title: '游戏内购买', status: 'pending', total: 1, done: 0, fullOut: true },
  { id: 's8', num: 8, title: '数据埋点', status: 'pending', total: 2, done: 0 },
];

const INITIAL_CHANGES = [
  {
    id: 'c1', type: 'delete', priority: 'high',
    label: '留言段',
    quotes: [
      { source: '你的口头指示', text: '只做最小 MVP：充值 + 给作者打赏（不能附 Message）+ 流水列表' },
      { source: '5/9 会议纪要 · 第 8 条', text: '打赏附言 先不做' },
    ],
    affects: [
      { ref: '设计图·打赏面板', detail: 'Message 输入区域 (M1)' },
      { ref: '埋点·donate_send_click', detail: 'has_message 参数可能不再需要' },
    ],
  },
  {
    id: 'c2', type: 'delete', priority: 'high',
    label: '打赏私信',
    quotes: [
      { source: 'PRD 评论 · Neo Yin · 5/12 16:13', text: '私信这次不做，消息通知要做' },
      { source: '5/9 会议纪要 · 第 4 条', text: '打赏私信相关 mvp 阶段先不做' },
    ],
  },
  {
    id: 'c3', type: 'move', priority: 'medium',
    label: '拉黑规则独立',
    dependsOn: 'c2',
    quotes: [
      {
        source: 'PRD 第 3 节 · 原文嵌套结构',
        text: '发出一条打赏私信\n  └ 发出打赏卡片（不landing到私信页面）\n  └ 打赏卡片算1条特殊消息，服从陌生人防打扰3条规则\n  └ 拉黑后，互相不可打赏',
      },
      {
        source: 'AI 推断',
        text: '"拉黑后互相不可打赏" 本质是业务规则，并不依赖私信功能存在。c2 删除私信后，应将其提升为独立条目，避免被误删',
      },
    ],
  },
  {
    id: 'c4', type: 'tbd', priority: 'high',
    label: 'take rate 数值',
    quotes: [
      { source: 'PRD 第 7 节 · 原文（等号后空白）', text: '用户收到打赏时，只会收到支付额 (1 - take rate) 的数额，暂定 take rate = ' },
      { source: '5/9 会议纪要 · 第 5 条', text: 'take rate 暂时先拍参考或对齐 roblox' },
    ],
  },
  {
    id: 'c5', type: 'tbd', priority: 'medium',
    label: '拉黑失败提示',
    quotes: [
      { source: 'PRD 评论 · Gong Shian · 5/15 14:33', text: '因为拉黑等原因，导致点击打赏失败要提示用户吗？' },
      { source: '回复状态', text: '（无人回复）' },
    ],
  },
  {
    id: 'c6', type: 'tbd', priority: 'high',
    label: '支付消息形态',
    dependsOn: 'c2',
    quotes: [
      { source: 'PRD 第 3 节 · 原文', text: '发送后...收到一条支付消息' },
      { source: 'AI 推断', text: 'c2 删除私信功能后，"支付消息"的具体形态（push / 站内信 / toast）未定义，需澄清' },
    ],
  },
  {
    id: 'c7', type: 'add', priority: 'medium',
    label: '深链接兜底',
    quotes: [
      { source: 'PRD 第 7 节 · 原文', text: '自己不能给自己打赏\n  └ 自己主页里面没有打赏按钮' },
      {
        source: 'AI 推断 · 缺失场景',
        text: '原 PRD 只覆盖"主页里没有按钮"一种入口拦截。但用户可能从搜索结果、深链接（OG share）、通知点击进入自己主页，需兜底拦截，否则存在漏洞',
      },
    ],
    newContent: '通过任何其他入口（搜索、深链接、通知点击）进入自己主页时，前端需拦截 Donate 按钮的点击行为，弹出 toast 提示"不能给自己打赏"',
  },
  {
    id: 'c8', type: 'modify', priority: 'medium',
    label: '风控阈值详化',
    quotes: [
      { source: 'PRD 第 7 节 · 原文', text: '风控和反作弊\n  └ 高频交易、高额交易等' },
      {
        source: 'PRD 评论 · ivanzou · 5/14 17:40',
        text: '以下是这个版本风控方案，具体的值上线后也可以随时调整：\nmin_amount：单笔打赏最小金额：10\namount_step：金额必须是这个步长的倍数：10\nmax_amount：单笔打赏最大金额：10000\nper_minute_count：付款方每分钟打赏次数上限：10\nper_day_count：付款方每日打赏次数上限：100\nper_day_amount：付款方每日打赏总金额上限：50000',
      },
    ],
    oldContent: '高频交易、高额交易等',
    newContent: '单笔最小 10 rezo / 步长 10 / 单笔最大 10,000 · 每分钟 10 次 · 每日 100 次 · 每日总额 50,000',
  },
];

// ============== Global Changes (全局先行模式数据) ==============

const INITIAL_GLOBAL_CHANGES = [
  {
    id: 'g1', type: 'delete', priority: 'high', scope: 'section',
    label: '第 6 节 · 内容打赏 整章 OUT',
    targetSection: 6,
    quotes: [
      { source: 'PRD 第 8 节 · 原标题', text: '内容打赏（本次不做）' },
      { source: '5/9 会议纪要 · 第 6 条', text: '内容打赏、游戏内购 mvp 先不做' },
    ],
  },
  {
    id: 'g2', type: 'delete', priority: 'high', scope: 'section',
    label: '第 7 节 · 游戏内购买 整章 OUT',
    targetSection: 7,
    quotes: [
      { source: '5/9 会议纪要 · 第 6 条', text: '内容打赏、游戏内购 mvp 先不做' },
      { source: 'PRD 第 8 节·游戏内购买', text: '完整章节描述（展示购买确认弹窗、消耗形商品元数据、支付状态等）' },
    ],
  },
  {
    id: 'g3', type: 'add', priority: 'high', scope: 'new-section',
    label: '新增 · 异常处理章节',
    quotes: [
      {
        source: 'AI 推断 · 标准 PRD 缺失项',
        text: '标准 PRD 应包含异常处理章节（网络异常、超时、漏单/补单、回调失败等）。原 PRD 完全没有相关内容，但 IAP 流程必有这些边界情况，缺失会导致测试无法覆盖',
      },
    ],
    newContent: '建议新增章节 "9. 异常处理"，覆盖：\n· 网络异常（流水加载失败、充值中断、打赏发送失败）\n· 支付超时（"等待中"超时判定与处理）\n· 漏单 / 补单（IAP 回调丢失的恢复机制）\n· 回调失败处理',
    affects: [
      { ref: '第 2 节 · 充值页面', detail: '需补充"等待中超时"规则' },
      { ref: '第 3 节 · 作者打赏', detail: '需补充"发送失败"处理' },
    ],
  },
  {
    id: 'g4', type: 'add', priority: 'medium', scope: 'new-section',
    label: '新增 · 账户异常处理',
    quotes: [
      {
        source: 'AI 推断 · 标准 PRD 缺失项',
        text: '原 PRD 未定义当用户被封禁、注销、设为隐私账号时的打赏 / 收款行为，但这些是实际可能发生的场景',
      },
    ],
    newContent: '建议新增章节 "10. 账户异常处理"，覆盖封禁 / 注销 / 隐私账号场景下 Donate 按钮的表现、流水可见性、通知规则',
  },
  {
    id: 'g5', type: 'tbd', priority: 'high', scope: 'cross',
    label: 'Take rate 数值跨段 TBD',
    quotes: [
      { source: 'PRD 第 7 节 · 原文（等号后空白）', text: '暂定 take rate = ' },
      { source: '5/9 会议纪要 · 第 5 条', text: 'take rate 暂时先拍参考或对齐 roblox' },
    ],
    affects: [
      { ref: '第 3 节 · 作者打赏', detail: '到账金额计算需要 take rate 数值' },
      { ref: '第 2 节 · 充值页面', detail: '1$ ~ 700 rezo 已扣 30% tax 的算式需对齐' },
      { ref: '埋点 · donate_send_success', detail: 'rez_amount 字段含义需明确（毛额还是净额）' },
    ],
  },
];

// ============== Reducer with History ==============

const HISTORY_LIMIT = 50;

const initialReducerState = {
  changes: INITIAL_CHANGES,
  globalChanges: INITIAL_GLOBAL_CHANGES,
  past: [],
  future: [],
};

const snapshot = (state) => ({
  changes: state.changes,
  globalChanges: state.globalChanges,
});

const changesReducer = (state, action) => {
  const pushHistory = (partial) => ({
    ...state, ...partial,
    past: [...state.past, snapshot(state)].slice(-HISTORY_LIMIT),
    future: [],
  });

  switch (action.type) {
    case 'UPDATE_SECTION':
      return pushHistory({
        changes: state.changes.map(c => c.id === action.id ? { ...c, status: action.status } : c),
      });
    case 'CARD_UNDO_SECTION':
      return pushHistory({
        changes: state.changes.map(c => c.id === action.id ? { ...c, status: undefined } : c),
      });
    case 'UPDATE_GLOBAL':
      return pushHistory({
        globalChanges: state.globalChanges.map(c => c.id === action.id ? { ...c, status: action.status } : c),
      });
    case 'CARD_UNDO_GLOBAL':
      return pushHistory({
        globalChanges: state.globalChanges.map(c => c.id === action.id ? { ...c, status: undefined } : c),
      });
    case 'GLOBAL_UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        ...state, ...previous,
        past: state.past.slice(0, -1),
        future: [snapshot(state), ...state.future].slice(0, HISTORY_LIMIT),
      };
    }
    case 'GLOBAL_REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        ...state, ...next,
        past: [...state.past, snapshot(state)].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
      };
    }
    default:
      return state;
  }
};

// ============== Theme ==============

const C = {
  bg: '#faf9f5',
  bgElevated: '#ffffff',
  bgSubtle: '#f3f1ea',
  bgHover: '#ece9df',
  border: '#e3dfd2',
  borderStrong: '#c9c4b3',
  text: '#1c1a14',
  textSecondary: '#605c4f',
  textTertiary: '#8e8a7c',
  accent: '#c2410c',
  accentBg: '#fef3ee',
  accentBorder: '#fcd9c4',
  delBg: '#fef2f2',
  delBorder: '#fca5a5',
  delText: '#991b1b',
  addBg: '#ecfdf5',
  addBorder: '#86efac',
  addText: '#14532d',
  tbdBg: '#fefce8',
  tbdBorder: '#fcd34d',
  tbdText: '#713f12',
  moveBg: '#eff6ff',
  moveBorder: '#93c5fd',
  moveText: '#1e3a8a',
};

const TYPE_META = {
  delete: { label: '删除', icon: '−', color: C.delText, bg: C.delBg, border: C.delBorder },
  add:    { label: '新增', icon: '+', color: C.addText, bg: C.addBg, border: C.addBorder },
  modify: { label: '修改', icon: '±', color: C.accent, bg: C.accentBg, border: C.accentBorder },
  move:   { label: '移动', icon: '↕', color: C.moveText, bg: C.moveBg, border: C.moveBorder },
  tbd:    { label: 'TBD',  icon: '?', color: C.tbdText, bg: C.tbdBg, border: C.tbdBorder },
};

// ============== Main Component ==============

const PRDReviewDemo = () => {
  const [historyState, dispatch] = useReducer(changesReducer, initialReducerState);
  const { changes, globalChanges, past, future } = historyState;
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;

  const [hoveredId, setHoveredId] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [discussingId, setDiscussingId] = useState(null);
  const [discussionInput, setDiscussionInput] = useState('');
  const [designOpen, setDesignOpen] = useState(false);
  const [mode, setMode] = useState('section');

  // ----- 双向滚动联动：activeId 变化时，触发主区与右栏的滚动跳转 -----
  useEffect(() => {
    if (!activeId) return;
    const raf = requestAnimationFrame(() => {
      const prdEl = document.querySelector(`[data-prd-change="${activeId}"]`);
      const cardEl = document.querySelector(`[data-card-change="${activeId}"]`);
      if (prdEl) prdEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (cardEl) cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => cancelAnimationFrame(raf);
  }, [activeId]);

  // ----- 全局键盘快捷键：Cmd/Ctrl+Z 撤销，Cmd/Ctrl+Shift+Z 或 Cmd/Ctrl+Y 重做 -----
  useEffect(() => {
    const handler = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return; // 输入框内不拦截
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch({ type: 'GLOBAL_UNDO' });
      } else if ((e.key === 'z' && e.shiftKey) || e.key === 'y') {
        e.preventDefault();
        dispatch({ type: 'GLOBAL_REDO' });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // ----- 段内变更操作 -----
  const updateStatus = (id, status) => {
    dispatch({ type: 'UPDATE_SECTION', id, status });
    setActiveId(null);
  };
  const handleUndo = (id) => {
    dispatch({ type: 'CARD_UNDO_SECTION', id });
    setActiveId(id);
  };

  // ----- 全局变更操作（全局先行模式） -----
  const updateGlobalStatus = (id, status) => {
    dispatch({ type: 'UPDATE_GLOBAL', id, status });
    setActiveId(null);
  };
  const handleGlobalUndo = (id) => {
    dispatch({ type: 'CARD_UNDO_GLOBAL', id });
    setActiveId(id);
  };

  // ----- 全局 undo/redo（影响 history 栈整体） -----
  const globalUndo = () => dispatch({ type: 'GLOBAL_UNDO' });
  const globalRedo = () => dispatch({ type: 'GLOBAL_REDO' });

  const getChange = (id) => changes.find(c => c.id === id);
  const getStatus = (id) => getChange(id)?.status || 'pending';
  const getGlobalChange = (id) => globalChanges.find(c => c.id === id);
  const getGlobalStatus = (id) => getGlobalChange(id)?.status || 'pending';
  const isLit = (id) => hoveredId === id || activeId === id;

  const pending = changes.filter(c => !c.status || c.status === 'pending');
  const accepted = changes.filter(c => c.status === 'accepted');
  const rejected = changes.filter(c => c.status === 'rejected');

  const sectionProgress = `${accepted.length + rejected.length}/${changes.length}`;
  const globalProgress = SECTIONS.reduce((acc, s) => acc + s.done, 0);
  const globalTotal = SECTIONS.reduce((acc, s) => acc + s.total, 0);

  return (
    <div className="w-full h-screen flex flex-col overflow-hidden" style={{
      backgroundColor: C.bg, color: C.text,
      fontFamily: "'Manrope', -apple-system, BlinkMacSystemFont, sans-serif",
      fontSize: '14px', lineHeight: 1.6,
    }}>
      <GlobalStyles />
      <TopBar
        mode={mode} setMode={setMode}
        globalProgress={globalProgress} globalTotal={globalTotal}
        canUndo={canUndo} canRedo={canRedo}
        onUndo={globalUndo} onRedo={globalRedo}
      />

      <main className="flex-1 flex overflow-hidden">
        <LeftSidebar
          globalProgress={globalProgress} globalTotal={globalTotal}
          globalChanges={globalChanges}
          mode={mode}
        />

        {mode === 'section' ? (
          <>
            <MainContent
              changes={changes}
              activeId={activeId} setActiveId={setActiveId}
              isLit={isLit} getStatus={getStatus}
            />
            <RightPanel
              changes={changes}
              hoveredId={hoveredId} setHoveredId={setHoveredId}
              activeId={activeId} setActiveId={setActiveId}
              onAccept={(id) => updateStatus(id, 'accepted')}
              onReject={(id) => updateStatus(id, 'rejected')}
              onUndo={handleUndo}
              onDiscuss={(id) => { setDiscussingId(id); setDiscussionInput(''); }}
              sectionProgress={sectionProgress}
              onOpenDesign={() => setDesignOpen(true)}
            />
          </>
        ) : (
          <>
            <GlobalView
              globalChanges={globalChanges}
              activeId={activeId} setActiveId={setActiveId}
              hoveredId={hoveredId} setHoveredId={setHoveredId}
              isLit={isLit}
              onSwitchToSection={() => setMode('section')}
            />
            <RightPanel
              changes={globalChanges}
              isGlobal={true}
              hoveredId={hoveredId} setHoveredId={setHoveredId}
              activeId={activeId} setActiveId={setActiveId}
              onAccept={(id) => updateGlobalStatus(id, 'accepted')}
              onReject={(id) => updateGlobalStatus(id, 'rejected')}
              onUndo={handleGlobalUndo}
              onDiscuss={(id) => { setDiscussingId(id); setDiscussionInput(''); }}
              sectionProgress={`${globalChanges.filter(c => c.status).length}/${globalChanges.length}`}
              onOpenDesign={() => setDesignOpen(true)}
            />
          </>
        )}
      </main>

      {designOpen && (
        <DesignSheet
          onClose={() => setDesignOpen(false)}
          changes={changes}
          onAccept={(id) => updateStatus(id, 'accepted')}
          onReject={(id) => updateStatus(id, 'rejected')}
        />
      )}

      {discussingId && (
        <DiscussionModal
          change={mode === 'section' ? getChange(discussingId) : getGlobalChange(discussingId)}
          input={discussionInput} setInput={setDiscussionInput}
          onClose={() => setDiscussingId(null)}
          onSubmit={() => { setDiscussingId(null); setDiscussionInput(''); }}
        />
      )}
    </div>
  );
};

// ============== Top Bar ==============

const TopBar = ({ mode, setMode, globalProgress, globalTotal, canUndo, canRedo, onUndo, onRedo }) => (
  <header className="flex items-center justify-between px-6 border-b shrink-0" style={{
    height: 56, backgroundColor: C.bgElevated, borderColor: C.border,
  }}>
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded flex items-center justify-center" style={{ backgroundColor: C.accent }}>
          <Layers size={15} color="white" strokeWidth={2.5} />
        </div>
        <div className="font-display" style={{ fontWeight: 600, fontSize: 15, letterSpacing: '-0.01em' }}>
          PRD Review
        </div>
      </div>
      <div className="w-px h-5" style={{ backgroundColor: C.border }} />
      <div className="flex items-center gap-1.5 text-xs" style={{ color: C.textSecondary }}>
        <span>Rezo Coin 1.0</span>
        <ChevronRight size={12} />
        <span>MVP Review</span>
        <ChevronRight size={12} />
        <span style={{ color: C.text, fontWeight: 500 }}>
          {mode === 'global' ? '全局先行视图' : '3. 作者打赏'}
        </span>
      </div>

      {/* Undo / Redo */}
      <div className="w-px h-5 ml-1" style={{ backgroundColor: C.border }} />
      <div className="flex items-center gap-0.5">
        <button onClick={onUndo} disabled={!canUndo}
          className="w-7 h-7 rounded flex items-center justify-center transition-all"
          style={{
            color: canUndo ? C.textSecondary : C.textTertiary,
            opacity: canUndo ? 1 : 0.4, cursor: canUndo ? 'pointer' : 'not-allowed',
          }}
          onMouseEnter={(e) => { if (canUndo) e.currentTarget.style.backgroundColor = C.bgSubtle; }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
          title="撤销 (⌘Z)">
          <Undo2 size={14} />
        </button>
        <button onClick={onRedo} disabled={!canRedo}
          className="w-7 h-7 rounded flex items-center justify-center transition-all"
          style={{
            color: canRedo ? C.textSecondary : C.textTertiary,
            opacity: canRedo ? 1 : 0.4, cursor: canRedo ? 'pointer' : 'not-allowed',
          }}
          onMouseEnter={(e) => { if (canRedo) e.currentTarget.style.backgroundColor = C.bgSubtle; }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
          title="重做 (⇧⌘Z)">
          <Redo2 size={14} />
        </button>
      </div>
    </div>

    <div className="flex items-center gap-2 p-1 rounded-lg" style={{ backgroundColor: C.bgSubtle }}>
      {[
        { id: 'global', label: '全局先行', icon: <LayoutGrid size={12} /> },
        { id: 'section', label: '段内驻留', icon: <FileText size={12} /> },
      ].map(m => (
        <button key={m.id} onClick={() => setMode(m.id)}
          className="flex items-center gap-1.5 px-3 py-1 rounded transition-all"
          style={{
            backgroundColor: mode === m.id ? C.bgElevated : 'transparent',
            color: mode === m.id ? C.text : C.textSecondary,
            fontSize: 12, fontWeight: mode === m.id ? 600 : 500,
            boxShadow: mode === m.id ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
          }}>
          {m.icon}{m.label}
        </button>
      ))}
    </div>

    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2 text-xs" style={{ color: C.textSecondary }}>
        <span>整体进度</span>
        <div className="flex items-center gap-1.5">
          <div className="h-1.5 rounded-full overflow-hidden" style={{ width: 80, backgroundColor: C.bgSubtle }}>
            <div className="h-full rounded-full transition-all" style={{
              width: `${(globalProgress / globalTotal) * 100}%`, backgroundColor: C.accent,
            }} />
          </div>
          <span className="font-mono" style={{ color: C.text, fontWeight: 600 }}>
            {globalProgress}/{globalTotal}
          </span>
        </div>
      </div>
      <button className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium" style={{
        backgroundColor: C.text, color: 'white',
      }}>
        <Download size={12} />导出
      </button>
    </div>
  </header>
);

// ============== Left Sidebar ==============

const LeftSidebar = ({ globalProgress, globalTotal, globalChanges = [], mode }) => {
  // 在全局模式下，根据 globalChanges (g1/g2) 状态动态更新段的 OUT 标识
  const sectionOutStatus = {};
  globalChanges.filter(g => g.scope === 'section').forEach(g => {
    sectionOutStatus[g.targetSection] = g.status; // 'accepted' | 'rejected' | undefined(pending)
  });

  return (
  <aside className="border-r overflow-y-auto shrink-0" style={{
    width: 240, backgroundColor: C.bg, borderColor: C.border,
  }}>
    <div className="p-4">
      <div className="text-xs font-medium mb-3 uppercase tracking-wider" style={{
        color: C.textTertiary, fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
      }}>
        Sections · 8
      </div>
      <div className="space-y-0.5">
        {SECTIONS.map(s => {
          // global 模式下，不显示 active 高亮（因为没有在 review 任何段）
          const isActive = mode === 'section' && s.status === 'active';
          const isDone = s.status === 'done';
          // 全局模式下的 OUT 状态：accepted = 实线已 OUT；pending = 建议 OUT；rejected = 保留
          const globalOutStatus = mode === 'global' ? sectionOutStatus[s.num] : undefined;
          const showOutPending = mode === 'global' && (s.num in sectionOutStatus) && !globalOutStatus;
          const showOutAccepted = (mode === 'global' && globalOutStatus === 'accepted') ||
                                  (mode === 'section' && s.fullOut);
          return (
            <div key={s.id}
              className="flex items-center gap-2.5 px-2.5 py-2 rounded-md cursor-pointer transition-colors"
              style={{
                backgroundColor: isActive ? C.accentBg : 'transparent',
                color: isActive ? C.accent : isDone ? C.textSecondary : C.text,
              }}
              onMouseEnter={e => { if (!isActive) e.currentTarget.style.backgroundColor = C.bgSubtle; }}
              onMouseLeave={e => { if (!isActive) e.currentTarget.style.backgroundColor = 'transparent'; }}>
              <div className="shrink-0">
                {isDone ? <CheckCircle2 size={14} style={{ color: '#22c55e' }} />
                  : isActive ? <CircleDot size={14} style={{ color: C.accent }} />
                  : <Circle size={14} style={{ color: C.textTertiary }} />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm truncate" style={{
                  fontWeight: isActive ? 600 : 500,
                  textDecoration: showOutAccepted ? 'line-through' : 'none',
                }}>
                  {s.num}. {s.title}
                </div>
                {showOutAccepted && (
                  <div className="text-[10px] font-mono mt-0.5" style={{ color: C.delText }}>
                    ENTIRE OUT
                  </div>
                )}
                {showOutPending && (
                  <div className="text-[10px] font-mono mt-0.5" style={{ color: C.delText }}>
                    建议 OUT (待确认)
                  </div>
                )}
              </div>
              <div className="text-[10px] font-mono shrink-0" style={{
                color: isActive ? C.accent : C.textTertiary,
              }}>{s.done}/{s.total}</div>
            </div>
          );
        })}
      </div>
    </div>
    <div className="px-4 py-4 border-t mt-2" style={{ borderColor: C.border }}>
      <div className="text-xs font-medium mb-2 uppercase tracking-wider" style={{
        color: C.textTertiary, fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
      }}>Overall</div>
      <div className="flex items-baseline gap-1.5">
        <span className="font-display" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em' }}>
          {Math.round((globalProgress / globalTotal) * 100)}
        </span>
        <span className="text-xs" style={{ color: C.textTertiary }}>%</span>
      </div>
      <div className="text-xs mt-1" style={{ color: C.textSecondary }}>
        {globalProgress} of {globalTotal} changes processed
      </div>
    </div>
  </aside>
  );
};

// ============== DiffBlock (unified visual encoding) ==============

const DiffBlock = ({ changeId, type, status, isLit, onClick, hint, children, oldContent, newContent }) => {
  if (status === 'accepted' && type === 'delete') return null;
  if (status === 'rejected' && type === 'add') return null;
  if (status === 'rejected' && type === 'move') return null;

  // ---- modify 类型：上"−"删除原文，下"+"新增新文 ----
  if (type === 'modify') {
    // accepted：只保留新文（无装饰，作为正文一部分）
    if (status === 'accepted') {
      return (
        <div data-prd-change={changeId} style={{
          padding: '4px 0', margin: '4px 0',
          borderLeft: `2px solid ${C.addBorder}`, paddingLeft: 12,
        }}>{newContent}</div>
      );
    }
    // rejected：只保留原文（无装饰，恢复正常）
    if (status === 'rejected') {
      return (
        <div data-prd-change={changeId} style={{ padding: '4px 0' }}>
          {oldContent}
        </div>
      );
    }
    // pending：上下两块红+绿
    const modCfg = TYPE_META.modify;
    return (
      <div onClick={onClick}
        data-prd-change={changeId}
        className="change-segment"
        style={{
          borderLeft: `3px solid ${modCfg.border}`,
          borderRadius: '0 6px 6px 0',
          margin: '8px 0',
          cursor: 'pointer',
          transition: 'all 0.2s',
          boxShadow: isLit ? `0 0 0 2px ${C.accent}, 0 4px 12px ${C.accent}25` : 'none',
          transform: isLit ? 'translateX(2px)' : 'none',
          overflow: 'hidden',
        }}>
        {/* 上：删除原文 */}
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 10,
          backgroundColor: C.delBg, padding: '8px 12px',
          color: C.delText,
          textDecoration: 'line-through', textDecorationThickness: '1.5px',
        }}>
          <span style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontWeight: 700, fontSize: 16, lineHeight: 1.5,
            flexShrink: 0, minWidth: 14, textAlign: 'center', userSelect: 'none',
            textDecoration: 'none',
          }}>−</span>
          <div style={{ flex: 1 }}>{oldContent}</div>
        </div>
        {/* 下：新增新文 */}
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 10,
          backgroundColor: C.addBg, padding: '8px 12px',
          color: C.addText,
          borderTop: `1px solid ${C.border}`,
        }}>
          <span style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontWeight: 700, fontSize: 16, lineHeight: 1.5,
            flexShrink: 0, minWidth: 14, textAlign: 'center', userSelect: 'none',
          }}>+</span>
          <div style={{ flex: 1 }}>{newContent}</div>
        </div>
      </div>
    );
  }

  const showAsMarked = !status || status === 'pending' ||
                       (status === 'accepted' && type === 'move') ||
                       (status === 'accepted' && type === 'add');

  // For accepted add: show as normal text but with subtle marker
  if (status === 'accepted' && type === 'add') {
    return (
      <div data-prd-change={changeId} style={{
        padding: '4px 0', margin: '4px 0',
        borderLeft: `2px solid ${C.addBorder}`, paddingLeft: 12,
      }}>{children}</div>
    );
  }

  // For accepted move: hide the original position
  if (status === 'accepted' && type === 'move') return null;

  // For rejected delete: show as normal text (no styling)
  if (status === 'rejected' && type === 'delete') {
    return <div data-prd-change={changeId} style={{ padding: '4px 0' }}>{children}</div>;
  }

  // Marked (pending) state
  const cfg = TYPE_META[type];
  return (
    <div onClick={onClick}
      data-prd-change={changeId}
      className="change-segment"
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 10,
        backgroundColor: cfg.bg,
        borderLeft: `3px solid ${cfg.border}`,
        borderRadius: '0 6px 6px 0',
        padding: '8px 12px',
        margin: '8px 0',
        cursor: 'pointer',
        transition: 'all 0.2s',
        boxShadow: isLit ? `0 0 0 2px ${C.accent}, 0 4px 12px ${C.accent}25` : 'none',
        transform: isLit ? 'translateX(2px)' : 'none',
      }}>
      <span style={{
        fontFamily: "'JetBrains Mono', monospace",
        color: cfg.color, fontWeight: 700, fontSize: 16,
        lineHeight: 1.5, flexShrink: 0, userSelect: 'none',
        minWidth: 14, textAlign: 'center',
      }}>{cfg.icon}</span>
      <div style={{
        flex: 1, color: cfg.color,
        textDecoration: type === 'delete' ? 'line-through' : 'none',
        textDecorationColor: type === 'delete' ? cfg.color : 'inherit',
        textDecorationThickness: '1.5px',
      }}>
        {children}
        {hint && (
          <div style={{
            marginTop: 6, fontSize: 11,
            fontFamily: "'JetBrains Mono', monospace",
            color: cfg.color, fontWeight: 600,
            textDecoration: 'none',
            opacity: 0.85,
          }}>{hint}</div>
        )}
      </div>
    </div>
  );
};

const TBDInline = ({ changeId, label, isLit, onClick }) => (
  <span onClick={onClick} data-prd-change={changeId} className="cursor-pointer transition-all" style={{
    display: 'inline-flex', alignItems: 'center', gap: 4,
    backgroundColor: C.tbdBg, color: C.tbdText,
    border: `1px dashed ${C.tbdBorder}`,
    borderRadius: 4, padding: '1px 6px', margin: '0 2px',
    fontFamily: "'JetBrains Mono', monospace", fontSize: 11, fontWeight: 500,
    boxShadow: isLit ? `0 0 0 2px ${C.accent}` : 'none',
  }}>
    <span style={{ fontSize: 9 }}>🔴</span>TBD: {label}
  </span>
);

// ============== Main Content ==============

const MainContent = ({ changes, activeId, setActiveId, isLit, getStatus }) => {
  return (
    <section className="flex-1 overflow-y-auto" style={{ backgroundColor: C.bgElevated }}>
      <div className="max-w-3xl mx-auto px-12 py-10">
        {/* Section Header */}
        <div className="flex items-baseline gap-3 mb-6 pb-4 border-b" style={{ borderColor: C.border }}>
          <div className="font-mono text-xs px-2 py-0.5 rounded" style={{
            backgroundColor: C.accentBg, color: C.accent, fontWeight: 600,
          }}>3 / 8</div>
          <h1 className="font-display" style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>
            作者打赏
          </h1>
          <div className="ml-auto flex items-center gap-2 text-xs" style={{ color: C.textSecondary }}>
            <Sparkles size={12} /><span>AI 识别 8 处变更</span>
          </div>
        </div>

        {/* Status banner */}
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-md mb-6" style={{
          backgroundColor: C.accentBg, border: `1px solid ${C.accentBorder}`,
        }}>
          <Info size={14} style={{ color: C.accent }} />
          <div className="text-xs" style={{ color: C.text }}>
            <span style={{ fontWeight: 600 }}>模块状态：IN（带删减）</span>
            <span className="ml-2" style={{ color: C.textSecondary }}>
              本模块在 MVP 范围内，需处理 2 删除 / 1 移动 / 1 新增 / 1 修改 / 3 TBD
            </span>
          </div>
        </div>

        {/* PRD Body */}
        <div style={{ fontSize: 14.5, lineHeight: 1.85, color: C.text }}>
          <p style={{ marginBottom: 12 }}>
            他人个人主页，在关注按钮右侧增加按钮 <code style={inlineCode}>Donate</code>
          </p>

          <ul style={{ paddingLeft: 22, marginBottom: 20 }}>
            <li style={{ marginBottom: 8 }}>
              点击后拉起<strong>打赏面板</strong>
              <ul style={{ paddingLeft: 22, marginTop: 8 }}>
                <li style={{ marginBottom: 6 }}>
                  <strong>选择金额</strong>
                  <ul style={{ paddingLeft: 22, marginTop: 6 }}>
                    <li>点击数字卡片快速选择打赏额度：50、100、200、500、1,000、5,000</li>
                    <li>点击 others 选项拖拽数字：<code style={inlineCode}>10～10,000</code>（以 10 为最小颗粒度）</li>
                  </ul>
                </li>
              </ul>
            </li>
          </ul>

          {/* CHANGE c1: Delete message section */}
          <DiffBlock
            changeId="c1" type="delete"
            status={getStatus('c1')}
            isLit={isLit('c1')}
            onClick={() => setActiveId('c1')}
          >
            <div><strong>留言（可选）</strong></div>
            <div style={{ paddingLeft: 14, marginTop: 6 }}>
              默认文案（随机）：
              <div style={{
                marginTop: 6, padding: '8px 10px',
                backgroundColor: 'rgba(255,255,255,0.5)', borderRadius: 4, fontSize: 13,
              }}>
                I love what you make · Looking forward to more from you · I'm a big fan of your work · Your work means a lot to me · Thanks for everything you do · Can't wait to see what's next · You inspire me to keep going · I've been following you for a while · Your work made my week · Please keep doing what you do
              </div>
            </div>
          </DiffBlock>

          <ul style={{ paddingLeft: 22, marginBottom: 20 }}>
            <li style={{ marginBottom: 6 }}>
              <strong>打赏按钮文案</strong>
              <ul style={{ paddingLeft: 22, marginTop: 6 }}>
                <li>余额充足，点击后直接支付</li>
                <li>余额不足，点击后进充值面板</li>
              </ul>
            </li>
            <li style={{ marginBottom: 8 }}>
              <strong>发送后，</strong>
              <ul style={{ paddingLeft: 22, marginTop: 8 }}>
                <li>展示一个全屏蒙层动画，增加支付仪式感（1~2s）</li>
                <li>一次强震动反馈</li>
              </ul>
            </li>
          </ul>

          {/* CHANGE c2: Delete private message */}
          <DiffBlock
            changeId="c2" type="delete"
            status={getStatus('c2')}
            isLit={isLit('c2')}
            onClick={() => setActiveId('c2')}
          >
            <div><strong>发出一条打赏私信</strong></div>
            <div style={{ paddingLeft: 14, marginTop: 6 }}>
              <div>· 发出打赏卡片（不 landing 到私信页面）</div>
              <div>· 打赏卡片算 1 条特殊消息，服从陌生人防打扰 3 条规则</div>
              {/* CHANGE c3: move blacklist rule out - nested inside c2's visual */}
              <DiffBlock
                changeId="c3" type="move"
                status={getStatus('c3')}
                isLit={isLit('c3')}
                onClick={(e) => { e?.stopPropagation?.(); setActiveId('c3'); }}
                hint="→ 移到下方独立条目"
              >
                · 拉黑后，互相不可打赏
              </DiffBlock>
            </div>
          </DiffBlock>

          {/* When c3 accepted: show the moved content as new standalone block */}
          {getStatus('c3') === 'accepted' && (
            <DiffBlock
              changeId="c3" type="add"
              status="accepted"
              isLit={false}
            >
              <div><strong>拉黑机制：</strong>拉黑后，双方互相不可打赏（独立业务规则）</div>
            </DiffBlock>
          )}

          <p style={{ marginTop: 8 }}>
            收到一条支付消息&nbsp;
            <TBDInline
              changeId="c6"
              label="形态待定"
              isLit={isLit('c6')}
              onClick={() => setActiveId('c6')}
            />
          </p>

          {/* Take rate */}
          <h2 className="font-display" style={{
            fontSize: 18, fontWeight: 600, marginTop: 28, marginBottom: 10,
            letterSpacing: '-0.01em',
          }}>Take rate</h2>
          <p style={{ marginBottom: 12 }}>
            用户收到打赏时，只会收到支付额 <code style={inlineCode}>(1 - take rate)</code> 的数额，暂定 take rate =&nbsp;
            <TBDInline
              changeId="c4"
              label="数值未填"
              isLit={isLit('c4')}
              onClick={() => setActiveId('c4')}
            />
          </p>

          {/* Self-tip */}
          <h2 className="font-display" style={{
            fontSize: 18, fontWeight: 600, marginTop: 28, marginBottom: 10,
            letterSpacing: '-0.01em',
          }}>自己不能给自己打赏</h2>
          <p style={{ marginBottom: 12 }}>自己主页里面没有打赏按钮</p>

          {/* CHANGE c7: Add - 深链接兜底 */}
          <DiffBlock
            changeId="c7" type="add"
            status={getStatus('c7')}
            isLit={isLit('c7')}
            onClick={() => setActiveId('c7')}
          >
            <div>
              <strong>兜底拦截：</strong>
              通过任何其他入口（搜索、深链接、通知点击）进入自己主页时，前端需拦截 Donate 按钮的点击行为，弹出 toast 提示 "不能给自己打赏"
            </div>
          </DiffBlock>

          {/* Blacklist TBD */}
          <h2 className="font-display" style={{
            fontSize: 18, fontWeight: 600, marginTop: 28, marginBottom: 10,
            letterSpacing: '-0.01em',
          }}>拉黑规则</h2>
          <p style={{ marginBottom: 12 }}>
            因拉黑等原因导致点击 Donate 失败时，是否提示用户？&nbsp;
            <TBDInline
              changeId="c5"
              label="提示策略待定"
              isLit={isLit('c5')}
              onClick={() => setActiveId('c5')}
            />
          </p>

          {/* Risk control - modify example */}
          <h2 className="font-display" style={{
            fontSize: 18, fontWeight: 600, marginTop: 28, marginBottom: 10,
            letterSpacing: '-0.01em',
          }}>风控和反作弊</h2>
          <DiffBlock
            changeId="c8" type="modify"
            status={getStatus('c8')}
            isLit={isLit('c8')}
            onClick={() => setActiveId('c8')}
            oldContent={<span>高频交易、高额交易等</span>}
            newContent={
              <div>
                <div style={{ marginBottom: 4 }}>单笔最小金额：<strong>10 rezo</strong> · 金额步长：<strong>10</strong> · 单笔最大：<strong>10,000</strong></div>
                <div>每分钟次数上限：<strong>10</strong> · 每日次数上限：<strong>100</strong> · 每日总额上限：<strong>50,000</strong></div>
              </div>
            }
          />

          <div className="flex items-center gap-2 mt-10 pt-6 border-t" style={{
            borderColor: C.border, color: C.textTertiary, fontSize: 12,
          }}>
            <Circle size={8} />
            <span className="font-mono">End of section · 处理完后点击右下"下一段"</span>
          </div>
        </div>
      </div>
    </section>
  );
};

const inlineCode = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: 12.5, backgroundColor: C.bgSubtle,
  padding: '1px 6px', borderRadius: 3, color: C.text,
};

// ============== GlobalView (全局先行模式主区) ==============

const GlobalView = ({ globalChanges, activeId, setActiveId, hoveredId, setHoveredId, isLit, onSwitchToSection }) => {
  const sectionOutMap = {};
  globalChanges.filter(g => g.scope === 'section').forEach(g => {
    sectionOutMap[g.targetSection] = g;
  });
  const newSections = globalChanges.filter(g => g.scope === 'new-section');
  const crossSections = globalChanges.filter(g => g.scope === 'cross');

  return (
    <section className="flex-1 overflow-y-auto" style={{ backgroundColor: C.bgElevated }}>
      <div className="max-w-4xl mx-auto px-10 py-10">
        {/* Header */}
        <div className="flex items-baseline gap-3 mb-6 pb-4 border-b" style={{ borderColor: C.border }}>
          <div className="font-mono text-xs px-2 py-0.5 rounded" style={{
            backgroundColor: C.accentBg, color: C.accent, fontWeight: 600,
          }}>GLOBAL</div>
          <h1 className="font-display" style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>
            全局先行视图
          </h1>
          <div className="ml-auto flex items-center gap-2 text-xs" style={{ color: C.textSecondary }}>
            <Sparkles size={12} />
            <span>AI 识别 {globalChanges.length} 处全局变更</span>
          </div>
        </div>

        {/* Status banner */}
        <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-md mb-8" style={{
          backgroundColor: C.accentBg, border: `1px solid ${C.accentBorder}`,
        }}>
          <Info size={14} style={{ color: C.accent, marginTop: 2, flexShrink: 0 }} />
          <div className="text-xs" style={{ color: C.text, lineHeight: 1.6 }}>
            <span style={{ fontWeight: 600 }}>全局先行模式：</span>
            <span style={{ color: C.textSecondary }}>
              在进入段内细节 review 之前，先确认大盘变动 —— 整章 OUT / 新增章节 / 跨段调整。确认完后切到「段内驻留」继续段内细节。
            </span>
          </div>
        </div>

        {/* Section grid header */}
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display" style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>
            PRD 章节结构
          </h2>
          <span className="text-[10px] font-mono uppercase tracking-wider flex items-center gap-1" style={{ color: C.textTertiary }}>
            click section to enter detail <ArrowUpRight size={10} />
          </span>
        </div>

        {/* Section grid */}
        <div className="grid grid-cols-2 gap-3 mb-10">
          {SECTIONS.map(s => (
            <SectionCard
              key={s.id}
              section={s}
              outChange={sectionOutMap[s.num]}
              isLit={isLit}
              setHoveredId={setHoveredId}
              setActiveId={setActiveId}
              onSwitchToSection={onSwitchToSection}
            />
          ))}
          {newSections.map(g => (
            <NewSectionCard
              key={g.id}
              change={g}
              isLit={isLit(g.id)}
              onMouseEnter={() => setHoveredId(g.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => setActiveId(g.id)}
            />
          ))}
        </div>

        {/* Cross-section adjustments */}
        {crossSections.length > 0 && (
          <>
            <h2 className="font-display mb-3" style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>
              跨段调整
            </h2>
            <div className="space-y-2.5 mb-8">
              {crossSections.map(g => (
                <CrossSectionItem
                  key={g.id}
                  change={g}
                  isLit={isLit(g.id)}
                  onMouseEnter={() => setHoveredId(g.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => setActiveId(g.id)}
                />
              ))}
            </div>
          </>
        )}

        <div className="flex items-center gap-2 mt-10 pt-6 border-t" style={{
          borderColor: C.border, color: C.textTertiary, fontSize: 12,
        }}>
          <Circle size={8} />
          <span className="font-mono">End of global view · 全部确认后切到「段内驻留」继续细节</span>
        </div>
      </div>
    </section>
  );
};

const SectionCard = ({ section, outChange, isLit, setHoveredId, setActiveId, onSwitchToSection }) => {
  const status = outChange?.status;
  const isOutPending = outChange && !status;
  const isOutAccepted = outChange && status === 'accepted';
  const isOutRejected = outChange && status === 'rejected';
  const litNow = outChange && isLit(outChange.id);

  let cfg = {
    bg: C.bg, border: C.border, text: C.text,
    label: section.status === 'done' ? '✓ IN' : 'IN',
    labelBg: 'rgba(34,197,94,0.12)', labelColor: '#15803d',
    dashed: false, strike: false,
  };
  if (section.num === 3) {
    cfg = { ...cfg, label: 'IN · 处理中', labelBg: C.accentBg, labelColor: C.accent };
  }
  if (isOutPending) cfg = {
    bg: C.delBg, border: C.delBorder, text: C.delText,
    label: '建议 OUT', labelBg: 'rgba(255,255,255,0.6)', labelColor: C.delText,
    dashed: true, strike: false,
  };
  if (isOutAccepted) cfg = {
    bg: C.delBg, border: C.delBorder, text: C.delText,
    label: '✓ OUT', labelBg: 'rgba(255,255,255,0.6)', labelColor: C.delText,
    dashed: false, strike: true,
  };
  if (isOutRejected) cfg = {
    ...cfg, label: 'IN (保留)',
  };

  const handleClick = () => {
    if (outChange) {
      setActiveId(outChange.id);
    } else if (section.num === 3) {
      onSwitchToSection();
    } else {
      // 其他段 demo 里没有段内内容，给个提示但不切换
      setActiveId(null);
    }
  };

  return (
    <div
      onClick={handleClick}
      onMouseEnter={() => outChange && setHoveredId(outChange.id)}
      onMouseLeave={() => setHoveredId(null)}
      data-prd-change={outChange?.id}
      className="rounded-lg p-3.5 cursor-pointer transition-all"
      style={{
        backgroundColor: cfg.bg,
        border: `${cfg.dashed ? '1.5px dashed' : '1px solid'} ${litNow ? C.accent : cfg.border}`,
        boxShadow: litNow ? `0 0 0 2px ${C.accent}25, 0 4px 12px ${C.accent}20` : '0 1px 2px rgba(0,0,0,0.03)',
        transform: litNow ? 'translateY(-1px)' : 'none',
      }}>
      <div className="flex items-baseline justify-between mb-1.5">
        <div className="flex items-baseline gap-2">
          <div className="font-mono text-xs px-1.5 py-0.5 rounded" style={{
            backgroundColor: 'rgba(255,255,255,0.6)', color: cfg.text, fontWeight: 600,
          }}>{section.num}</div>
          <div className="font-display text-sm" style={{
            fontWeight: 600, color: cfg.text,
            textDecoration: cfg.strike ? 'line-through' : 'none',
          }}>{section.title}</div>
        </div>
        <div className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0" style={{
          backgroundColor: cfg.labelBg, color: cfg.labelColor, fontWeight: 700,
        }}>{cfg.label}</div>
      </div>
      <div className="text-[11px]" style={{ color: cfg.strike ? C.delText : C.textTertiary, opacity: cfg.strike ? 0.7 : 1 }}>
        {section.total} 处段内变更
      </div>
    </div>
  );
};

const NewSectionCard = ({ change, isLit, onMouseEnter, onMouseLeave, onClick }) => {
  const status = change.status;
  const isAccepted = status === 'accepted';
  const isRejected = status === 'rejected';

  let cfg = { bg: C.addBg, border: C.addBorder, text: C.addText, label: '建议新增', dashed: true };
  if (isAccepted) cfg = { ...cfg, label: '✓ 已新增', dashed: false };
  if (isRejected) cfg = { bg: C.bgSubtle, border: C.border, text: C.textTertiary, label: '✕ 已拒绝', dashed: false };

  return (
    <div
      onClick={onClick}
      onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}
      data-prd-change={change.id}
      className="rounded-lg p-3.5 cursor-pointer transition-all"
      style={{
        backgroundColor: cfg.bg,
        border: `${cfg.dashed ? '1.5px dashed' : '1px solid'} ${isLit ? C.accent : cfg.border}`,
        boxShadow: isLit ? `0 0 0 2px ${C.accent}25, 0 4px 12px ${C.accent}20` : '0 1px 2px rgba(0,0,0,0.03)',
        transform: isLit ? 'translateY(-1px)' : 'none',
      }}>
      <div className="flex items-baseline justify-between mb-1.5">
        <div className="flex items-baseline gap-2">
          <div className="font-mono text-xs px-1.5 py-0.5 rounded" style={{
            backgroundColor: 'rgba(255,255,255,0.6)', color: cfg.text, fontWeight: 700,
          }}>＋</div>
          <div className="font-display text-sm" style={{ fontWeight: 600, color: cfg.text }}>
            {change.label.replace('新增 · ', '')}
          </div>
        </div>
        <div className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0" style={{
          backgroundColor: 'rgba(255,255,255,0.6)', color: cfg.text, fontWeight: 700,
        }}>{cfg.label}</div>
      </div>
      <div className="text-[11px]" style={{ color: C.textTertiary }}>
        AI 推断的标准 PRD 缺失项
      </div>
    </div>
  );
};

const CrossSectionItem = ({ change, isLit, onMouseEnter, onMouseLeave, onClick }) => {
  const status = change.status;
  const isAccepted = status === 'accepted';
  const isRejected = status === 'rejected';

  let cfg = { bg: C.tbdBg, border: C.tbdBorder, text: C.tbdText, label: '待澄清' };
  if (isAccepted) cfg = { bg: C.bgSubtle, border: C.border, text: C.textSecondary, label: '✓ 已搁置' };
  if (isRejected) cfg = { bg: C.bgSubtle, border: C.border, text: C.textTertiary, label: '✕ 已忽略' };

  return (
    <div
      onClick={onClick}
      onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}
      data-prd-change={change.id}
      className="rounded-lg p-3.5 cursor-pointer transition-all"
      style={{
        backgroundColor: cfg.bg,
        border: `1px solid ${isLit ? C.accent : cfg.border}`,
        boxShadow: isLit ? `0 0 0 2px ${C.accent}25, 0 4px 12px ${C.accent}20` : '0 1px 2px rgba(0,0,0,0.03)',
        transform: isLit ? 'translateY(-1px)' : 'none',
      }}>
      <div className="flex items-baseline justify-between mb-2">
        <div className="flex items-baseline gap-2">
          <span style={{ fontFamily: "'JetBrains Mono', monospace", color: cfg.text, fontSize: 15, fontWeight: 700, lineHeight: 1 }}>?</span>
          <div className="font-display text-sm" style={{ fontWeight: 600, color: cfg.text }}>
            {change.label}
          </div>
        </div>
        <div className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0" style={{
          backgroundColor: 'rgba(255,255,255,0.6)', color: cfg.text, fontWeight: 700,
        }}>{cfg.label}</div>
      </div>
      {change.affects && (
        <div className="mt-2 space-y-0.5">
          {change.affects.map((a, i) => (
            <div key={i} className="flex items-start gap-1 text-[11px]" style={{ color: C.textSecondary }}>
              <ArrowRight size={9} className="mt-0.5 shrink-0" style={{ color: cfg.text, opacity: 0.6 }} />
              <div>
                <span style={{ fontWeight: 600 }}>{a.ref}</span>
                <span style={{ color: C.textTertiary }}> · {a.detail}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============== Right Panel ==============

const RightPanel = ({
  changes, isGlobal, hoveredId, setHoveredId, activeId, setActiveId,
  onAccept, onReject, onUndo, onDiscuss, sectionProgress, onOpenDesign,
}) => {
  const pending = changes.filter(c => !c.status || c.status === 'pending');
  const resolved = changes.filter(c => c.status === 'accepted' || c.status === 'rejected');

  return (
    <aside className="border-l flex flex-col shrink-0" style={{
      width: 400, backgroundColor: C.bg, borderColor: C.border,
    }}>
      <div className="px-5 py-4 border-b shrink-0" style={{ borderColor: C.border }}>
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-medium uppercase tracking-wider" style={{
            color: C.textTertiary, fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
          }}>{isGlobal ? 'Global Changes' : 'Changes'}</div>
          <div className="text-xs font-mono px-2 py-0.5 rounded" style={{
            backgroundColor: C.bgElevated, color: C.textSecondary,
            border: `1px solid ${C.border}`,
          }}>{sectionProgress}</div>
        </div>
        <div className="font-display" style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>
          {isGlobal ? '全局先行 · 大盘变更' : '3. 作者打赏'}
        </div>
      </div>

      {!isGlobal && (
        <div onClick={onOpenDesign}
          className="mx-4 mt-4 px-3.5 py-2.5 rounded-md cursor-pointer transition-all card-hover"
          style={{ backgroundColor: C.bgElevated, border: `1px dashed ${C.borderStrong}` }}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ImageIcon size={14} style={{ color: C.textSecondary }} />
              <span className="text-xs" style={{ color: C.text, fontWeight: 500 }}>
                设计图标注 · 1 处
              </span>
            </div>
            <ChevronRight size={14} style={{ color: C.textTertiary }} />
          </div>
          <div className="text-xs mt-1" style={{ color: C.textTertiary }}>
            打赏面板 · Message 区域待删除 (M1)
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5">
        {pending.map(c => (
          <ChangeCard key={c.id} change={c}
            isLit={hoveredId === c.id || activeId === c.id}
            onEnter={() => setHoveredId(c.id)}
            onLeave={() => setHoveredId(null)}
            onClick={() => setActiveId(c.id)}
            onAccept={() => onAccept(c.id)}
            onReject={() => onReject(c.id)}
            onDiscuss={() => onDiscuss(c.id)}
          />
        ))}

        {resolved.length > 0 && (
          <>
            <div className="pt-2 pb-1 text-xs uppercase tracking-wider" style={{
              color: C.textTertiary, fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
            }}>已处理 · {resolved.length}</div>
            {resolved.map(c => <ResolvedCard key={c.id} change={c} onUndo={() => onUndo(c.id)} />)}
          </>
        )}

        {pending.length === 0 && resolved.length === changes.length && (
          <div className="text-center py-12">
            <CheckCircle2 size={32} style={{ color: '#22c55e', margin: '0 auto' }} />
            <div className="mt-3 text-sm font-medium">本段全部处理完成</div>
            <div className="text-xs mt-1" style={{ color: C.textSecondary }}>
              点击右下"下一段"继续
            </div>
          </div>
        )}
      </div>

      <div className="px-4 py-3 border-t flex items-center justify-between shrink-0" style={{
        borderColor: C.border, backgroundColor: C.bgElevated,
      }}>
        <button className="text-xs flex items-center gap-1" style={{ color: C.textSecondary }}>
          <ChevronRight size={12} style={{ transform: 'rotate(180deg)' }} />上一段
        </button>
        <button className="px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5" style={{
          backgroundColor: pending.length === 0 ? C.accent : C.bgSubtle,
          color: pending.length === 0 ? 'white' : C.textTertiary,
        }}>下一段<ChevronRight size={12} /></button>
      </div>
    </aside>
  );
};

// ============== Change Card (quote-based) ==============

const ChangeCard = ({ change, isLit, onEnter, onLeave, onClick, onAccept, onReject, onDiscuss }) => {
  const meta = TYPE_META[change.type];
  const isTBD = change.type === 'tbd';

  return (
    <div
      onMouseEnter={onEnter} onMouseLeave={onLeave} onClick={onClick}
      data-card-change={change.id}
      className="rounded-lg cursor-pointer transition-all overflow-hidden"
      style={{
        backgroundColor: C.bgElevated,
        border: `1px solid ${isLit ? C.accent : C.border}`,
        boxShadow: isLit ? `0 4px 16px ${C.accent}25` : '0 1px 2px rgba(0,0,0,0.03)',
        transform: isLit ? 'translateY(-1px)' : 'none',
      }}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 flex items-center gap-1.5 border-b" style={{
        borderColor: C.border, backgroundColor: C.bgSubtle,
      }}>
        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0" style={{
          backgroundColor: meta.bg, color: meta.color, fontWeight: 700,
          border: `1px solid ${meta.border}`,
        }}>
          <span style={{ fontSize: 12, lineHeight: 1 }}>{meta.icon}</span>
          {meta.label}
        </div>
        {change.priority === 'high' && (
          <div className="px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0" style={{
            backgroundColor: '#fef2f2', color: '#991b1b', fontWeight: 600,
          }}>🔴 阻塞</div>
        )}
        {change.dependsOn && (
          <div className="px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 flex items-center gap-1" style={{
            backgroundColor: C.bgElevated, color: C.textSecondary, fontWeight: 500,
            border: `1px solid ${C.border}`,
          }}>
            <GitBranch size={8} />依赖 {change.dependsOn}
          </div>
        )}
        <div className="ml-auto text-[11px] truncate" style={{ color: C.textTertiary }}>
          {change.label}
        </div>
      </div>

      {/* Quotes - core content */}
      <div className="px-3.5 py-3 space-y-2.5">
        {change.quotes.map((q, i) => (
          <div key={i} style={{
            paddingLeft: 10, borderLeft: `2px solid ${C.borderStrong}`,
          }}>
            <div className="text-[10px] font-mono mb-1 flex items-center gap-1" style={{
              color: C.textTertiary, fontWeight: 600,
            }}>
              <Quote size={9} />
              {q.source}
            </div>
            <div className="text-xs whitespace-pre-line" style={{
              color: C.text, lineHeight: 1.55,
              fontStyle: q.text.startsWith('（') ? 'italic' : 'normal',
              opacity: q.text.startsWith('（') ? 0.6 : 1,
            }}>
              {q.text}
            </div>
          </div>
        ))}

        {/* For add type, show the proposed new content */}
        {change.type === 'add' && change.newContent && (
          <div style={{
            marginTop: 8, padding: 10,
            backgroundColor: C.addBg,
            border: `1px solid ${C.addBorder}`,
            borderRadius: 4,
          }}>
            <div className="text-[10px] font-mono mb-1" style={{
              color: C.addText, fontWeight: 700,
            }}>＋ 建议新增内容</div>
            <div className="text-xs" style={{ color: C.addText, lineHeight: 1.55 }}>
              {change.newContent}
            </div>
          </div>
        )}
      </div>

      {/* Affects */}
      {change.affects && change.affects.length > 0 && (
        <div className="px-3.5 py-2.5 border-t" style={{
          borderColor: C.border, backgroundColor: C.bg,
        }}>
          <div className="text-[10px] uppercase tracking-wider mb-1.5" style={{
            color: C.textTertiary, fontFamily: "'JetBrains Mono', monospace",
          }}>可能波及</div>
          {change.affects.map((a, i) => (
            <div key={i} className="flex items-start gap-1 mb-1 text-[11px]" style={{ color: C.textSecondary }}>
              <ArrowRight size={9} className="mt-0.5 shrink-0" style={{ color: C.accent }} />
              <div>
                <span style={{ fontWeight: 600 }}>{a.ref}</span>
                <span style={{ color: C.textTertiary }}> · {a.detail}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className="px-3.5 py-2.5 border-t flex items-center gap-1.5" style={{
        borderColor: C.border,
      }}>
        {isTBD ? (
          <>
            <button onClick={(e) => { e.stopPropagation(); onDiscuss(); }}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium discuss-btn transition-colors"
              style={{ backgroundColor: C.text, color: 'white' }}>
              <MessageSquare size={11} />澄清
            </button>
            <button onClick={(e) => { e.stopPropagation(); onAccept(); }}
              className="px-2.5 py-1.5 rounded text-xs font-medium transition-colors"
              style={{ backgroundColor: C.bgSubtle, color: C.textSecondary }}>
              暂搁置
            </button>
          </>
        ) : (
          <>
            <button onClick={(e) => { e.stopPropagation(); onAccept(); }}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium accept-btn transition-colors"
              style={{ backgroundColor: C.addBg, color: C.addText, border: `1px solid ${C.addBorder}` }}>
              <Check size={11} strokeWidth={3} />Accept
            </button>
            <button onClick={(e) => { e.stopPropagation(); onReject(); }}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium reject-btn transition-colors"
              style={{ backgroundColor: C.delBg, color: C.delText, border: `1px solid ${C.delBorder}` }}>
              <X size={11} strokeWidth={3} />Reject
            </button>
            <button onClick={(e) => { e.stopPropagation(); onDiscuss(); }}
              className="p-1.5 rounded transition-colors discuss-btn"
              style={{ backgroundColor: C.bgSubtle, color: C.textSecondary }}>
              <MessageSquare size={12} />
            </button>
          </>
        )}
      </div>
    </div>
  );
};

const ResolvedCard = ({ change, onUndo }) => {
  const isAccepted = change.status === 'accepted';
  const meta = TYPE_META[change.type];
  return (
    <div className="resolved-card rounded-md px-3 py-2 flex items-center gap-2 transition-all">
      {isAccepted ? <Check size={12} style={{ color: '#22c55e' }} strokeWidth={3} />
        : <X size={12} style={{ color: C.delText }} strokeWidth={3} />}
      <span className="text-[10px] font-mono px-1 py-0.5 rounded shrink-0" style={{
        backgroundColor: meta.bg, color: meta.color, fontWeight: 600,
      }}>{meta.icon}</span>
      <div className="flex-1 text-xs truncate" style={{
        color: C.textSecondary,
        textDecoration: !isAccepted ? 'line-through' : 'none',
      }}>{change.label}</div>
      <div className="text-[10px] font-mono uppercase shrink-0" style={{
        color: isAccepted ? '#22c55e' : C.delText, fontWeight: 600,
      }}>{isAccepted ? 'accept' : 'reject'}</div>
      <button onClick={(e) => { e.stopPropagation(); onUndo(); }}
        className="resolved-undo p-1 rounded transition-all shrink-0"
        title="撤销 · 恢复为待处理">
        <Undo2 size={11} />
      </button>
    </div>
  );
};

// ============== Design Sheet ==============

const DesignSheet = ({ onClose, changes, onAccept, onReject }) => {
  const c1 = changes.find(c => c.id === 'c1');
  const c1Status = c1?.status || 'pending';

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center" style={{
      backgroundColor: 'rgba(28,26,20,0.4)', backdropFilter: 'blur(4px)',
    }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl rounded-t-2xl shadow-2xl"
        style={{ backgroundColor: C.bgElevated, maxHeight: '85vh', overflow: 'auto' }}>
        <div className="flex justify-center pt-3">
          <div className="w-12 h-1 rounded-full" style={{ backgroundColor: C.border }} />
        </div>

        <div className="px-8 py-5 border-b flex items-center justify-between" style={{ borderColor: C.border }}>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider mb-1" style={{
              color: C.textTertiary,
            }}>Design Annotation · 打赏面板</div>
            <div className="font-display" style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em' }}>
              Figma · DEVELOPER-REZ-2026
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded" style={{ color: C.textSecondary }}>
            <X size={18} />
          </button>
        </div>

        <div className="px-8 py-8 flex gap-8">
          <div className="shrink-0">
            <div className="rounded-lg overflow-hidden" style={{
              width: 320, border: `1px solid ${C.border}`,
              boxShadow: '0 12px 32px rgba(0,0,0,0.08)',
            }}>
              <div className="px-4 py-3 border-b text-center" style={{
                borderColor: C.border, backgroundColor: C.bgSubtle,
                fontSize: 11, fontWeight: 600, color: C.textSecondary,
              }}>Send a tip to @username</div>
              <div className="p-4">
                <div className="grid grid-cols-3 gap-2 mb-4">
                  {[50, 100, 200, 500, '1k', '5k'].map(n => (
                    <div key={n} className="aspect-square rounded flex items-center justify-center text-xs font-medium" style={{
                      border: `1px solid ${C.border}`, backgroundColor: C.bg,
                    }}>{n}</div>
                  ))}
                </div>
                <div className="text-center text-xs mb-4" style={{ color: C.textTertiary }}>· Others ·</div>

                <div className="relative mb-4">
                  <div style={{
                    border: `1px dashed ${C.borderStrong}`, borderRadius: 6,
                    padding: '20px 12px', backgroundColor: C.bgSubtle,
                    color: C.textTertiary, fontSize: 11, fontStyle: 'italic',
                    minHeight: 60,
                  }}>
                    Message (optional)<br />
                    <span style={{ fontSize: 10 }}>I love what you make</span>
                  </div>

                  {c1Status === 'pending' && (
                    <div className="absolute inset-0 rounded flex items-center justify-center" style={{
                      backgroundColor: 'rgba(220,38,38,0.18)',
                      border: `2px solid ${C.delText}`, borderRadius: 6,
                    }}>
                      <div className="absolute -top-2 -left-2 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono font-bold" style={{
                        backgroundColor: C.delText, color: 'white',
                      }}>M1</div>
                    </div>
                  )}

                  {c1Status === 'accepted' && (
                    <div className="absolute inset-0 rounded flex items-center justify-center" style={{
                      backgroundColor: 'rgba(34,197,94,0.12)',
                      border: `2px dashed ${C.addText}`, borderRadius: 6,
                    }}>
                      <div className="text-xs font-mono font-bold" style={{ color: C.addText }}>
                        ✓ 已确认删除
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded py-2 text-center text-xs font-medium" style={{
                  backgroundColor: C.accent, color: 'white',
                }}>Donate 200 rezo</div>
              </div>
            </div>
            <div className="text-[10px] text-center mt-2 font-mono" style={{ color: C.textTertiary }}>
              node-id=13420-116923
            </div>
          </div>

          <div className="flex-1">
            <div className="text-xs font-mono uppercase tracking-wider mb-3" style={{
              color: C.textTertiary,
            }}>Annotations · 1 item</div>

            <div className="rounded-lg overflow-hidden" style={{
              border: `1px solid ${c1Status === 'pending' ? C.delBorder : C.border}`,
              backgroundColor: C.bgElevated,
            }}>
              <div className="px-4 py-3 flex items-center gap-2" style={{
                backgroundColor: c1Status === 'pending' ? C.delBg : C.bgSubtle,
                borderBottom: `1px solid ${C.border}`,
              }}>
                <div className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono font-bold" style={{
                  backgroundColor: c1Status === 'pending' ? C.delText : '#22c55e', color: 'white',
                }}>M1</div>
                <div className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{
                  backgroundColor: 'white', color: C.delText, fontWeight: 700,
                  border: `1px solid ${C.delBorder}`,
                }}>− 删除</div>
                <div className="ml-auto text-[11px]" style={{ color: C.textTertiary }}>
                  关联文字 diff · c1
                </div>
              </div>

              <div className="p-4 space-y-2.5">
                {c1.quotes.map((q, i) => (
                  <div key={i} style={{
                    paddingLeft: 10, borderLeft: `2px solid ${C.borderStrong}`,
                  }}>
                    <div className="text-[10px] font-mono mb-1 flex items-center gap-1" style={{
                      color: C.textTertiary, fontWeight: 600,
                    }}>
                      <Quote size={9} />{q.source}
                    </div>
                    <div className="text-xs whitespace-pre-line" style={{
                      color: C.text, lineHeight: 1.55,
                    }}>{q.text}</div>
                  </div>
                ))}
              </div>

              {c1Status === 'pending' ? (
                <div className="px-4 py-3 border-t flex gap-1.5" style={{ borderColor: C.border }}>
                  <button onClick={() => onAccept('c1')}
                    className="flex-1 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 accept-btn"
                    style={{ backgroundColor: C.addBg, color: C.addText, border: `1px solid ${C.addBorder}` }}>
                    <Check size={11} strokeWidth={3} /> Accept
                  </button>
                  <button onClick={() => onReject('c1')}
                    className="flex-1 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 reject-btn"
                    style={{ backgroundColor: C.delBg, color: C.delText, border: `1px solid ${C.delBorder}` }}>
                    <X size={11} strokeWidth={3} /> Reject
                  </button>
                  <button className="px-2.5 py-1.5 rounded text-xs font-medium discuss-btn"
                    style={{ backgroundColor: C.bgSubtle, color: C.textSecondary }}>
                    <MessageSquare size={11} />
                  </button>
                </div>
              ) : (
                <div className="px-4 py-3 border-t text-xs font-mono uppercase tracking-wider" style={{
                  borderColor: C.border,
                  color: c1Status === 'accepted' ? '#22c55e' : C.delText, fontWeight: 600,
                }}>{c1Status === 'accepted' ? '✓ accepted · 已与文字 diff 联动' : '✕ rejected'}</div>
              )}
            </div>

            <div className="mt-6 p-3 rounded-md text-xs" style={{
              backgroundColor: C.bgSubtle, color: C.textSecondary, lineHeight: 1.6,
            }}>
              <div className="flex items-center gap-1.5 mb-1.5" style={{ color: C.text, fontWeight: 600 }}>
                <Info size={11} /> 关于这张图
              </div>
              本图为简化线框模拟，实际应用中通过 Figma MCP 拉取真实设计稿。
              红框 + 半透明遮罩为 AI 自动添加，可拖动调整范围。
              点击 Accept 后此图区域会自动加 "✓" 删除标记并通知设计协作。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============== Discussion Modal ==============

const DiscussionModal = ({ change, input, setInput, onClose, onSubmit }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{
    backgroundColor: 'rgba(28,26,20,0.5)', backdropFilter: 'blur(4px)',
  }} onClick={onClose}>
    <div onClick={(e) => e.stopPropagation()}
      className="w-full max-w-xl rounded-xl shadow-2xl overflow-hidden"
      style={{ backgroundColor: C.bgElevated }}>
      <div className="px-6 py-4 border-b" style={{ borderColor: C.border }}>
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-mono uppercase tracking-wider" style={{ color: C.textTertiary }}>
            讨论 / 持续修改
          </div>
          <button onClick={onClose} style={{ color: C.textSecondary }}><X size={16} /></button>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{
            backgroundColor: TYPE_META[change.type].bg, color: TYPE_META[change.type].color,
            fontWeight: 700, border: `1px solid ${TYPE_META[change.type].border}`,
          }}>{TYPE_META[change.type].icon} {TYPE_META[change.type].label}</div>
          <span className="font-display" style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em' }}>
            {change.label}
          </span>
        </div>
      </div>

      <div className="px-6 py-4 space-y-2.5" style={{ backgroundColor: C.bgSubtle, maxHeight: 280, overflowY: 'auto' }}>
        <div className="text-xs font-mono uppercase tracking-wider mb-2" style={{ color: C.textTertiary }}>
          原文依据
        </div>
        {change.quotes.map((q, i) => (
          <div key={i} style={{
            paddingLeft: 10, borderLeft: `2px solid ${C.borderStrong}`,
          }}>
            <div className="text-[10px] font-mono mb-1 flex items-center gap-1" style={{
              color: C.textTertiary, fontWeight: 600,
            }}>
              <Quote size={9} />{q.source}
            </div>
            <div className="text-xs whitespace-pre-line" style={{
              color: C.text, lineHeight: 1.55,
            }}>{q.text}</div>
          </div>
        ))}
      </div>

      <div className="px-6 py-4">
        <div className="text-xs font-mono uppercase tracking-wider mb-2" style={{ color: C.textTertiary }}>
          你的意见 / 补充信息
        </div>
        <textarea
          value={input} onChange={(e) => setInput(e.target.value)}
          placeholder="例如：我跟 Neo 确认过了，take rate 是 30%，对齐 Roblox。请把数值更新到 PRD 并补充说明。"
          className="w-full px-3 py-2.5 rounded-md text-sm outline-none transition-colors resize-none"
          style={{
            border: `1px solid ${C.border}`, backgroundColor: C.bg,
            fontFamily: "'Manrope', sans-serif", color: C.text, minHeight: 100,
          }}
          onFocus={(e) => e.target.style.borderColor = C.accent}
          onBlur={(e) => e.target.style.borderColor = C.border}
        />
      </div>

      <div className="px-6 py-4 border-t flex items-center justify-between" style={{
        borderColor: C.border, backgroundColor: C.bgSubtle,
      }}>
        <div className="text-xs flex items-center gap-1.5" style={{ color: C.textTertiary }}>
          <Sparkles size={11} />AI 会基于你的意见重新生成 diff
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-3 py-1.5 rounded text-xs font-medium" style={{
            color: C.textSecondary,
          }}>取消</button>
          <button onClick={onSubmit} disabled={!input.trim()}
            className="px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5"
            style={{
              backgroundColor: input.trim() ? C.accent : C.bgSubtle,
              color: input.trim() ? 'white' : C.textTertiary,
              opacity: input.trim() ? 1 : 0.6,
            }}>
            <Send size={11} />重新生成
          </button>
        </div>
      </div>
    </div>
  </div>
);

// ============== Global Styles ==============

const GlobalStyles = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Manrope:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');

    .font-display { font-family: 'Instrument Sans', sans-serif; letter-spacing: -0.015em; }
    .font-mono { font-family: 'JetBrains Mono', monospace; }
    * { box-sizing: border-box; }
    body, html, #root {
      margin: 0; padding: 0; height: 100%;
      font-family: 'Manrope', sans-serif;
      font-feature-settings: 'ss01', 'cv11';
    }
    .change-segment:hover { filter: brightness(0.98); }
    .card-hover:hover { transform: translateY(-1px); box-shadow: 0 4px 14px rgba(0,0,0,0.08); }

    /* 已处理卡片：默认淡化，hover 时实色突出 undo 按钮 */
    .resolved-card { opacity: 0.55; background-color: transparent; }
    .resolved-card:hover { opacity: 1; background-color: #f3f1ea; }
    .resolved-undo { color: #8e8a7c; opacity: 0; }
    .resolved-card:hover .resolved-undo { opacity: 1; }
    .resolved-undo:hover { background-color: #fef3ee; color: #c2410c; }
    button { font-family: 'Manrope', sans-serif; cursor: pointer; border: none; }
    textarea { font-family: 'Manrope', sans-serif; }
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: #c9c4b3; border-radius: 4px; }
    ::-webkit-scrollbar-thumb:hover { background: #a8a39a; }
    code { font-family: 'JetBrains Mono', monospace; }
  `}</style>
);

export default PRDReviewDemo;
