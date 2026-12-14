import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Network,
  Sparkles,
  Plus,
  Trash2,
  Download,
  GitBranch,
  LayoutGrid,
  ListTree,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Check,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  LocateFixed,
  ChevronsUpDown,
  X
} from 'lucide-react';
import { apiPost } from '../services/api';
import { TutorVoiceBar } from './TutorVoiceBar';
import { stopTutorSpeech } from '../utils/tutorVoice';

export interface MindMapBranch {
  title: string;
  subtopics: string[];
}

export interface MindMapData {
  title: string;
  branches: MindMapBranch[];
}

interface StudyPackMindMapProps {
  mindMap?: MindMapData | null;
  studyPackTitle: string;
  studyPackSummary: string;
  keywords?: string[];
  cheatSheet?: any[];
  onUpdateMindMap: (updated: MindMapData) => void;
  addToast: any;
  hideHeaderMeta?: boolean;
  onStudyActivity?: () => void;
}

const BRANCH_COLORS = [
  {
    bg: 'bg-indigo-50/95 dark:bg-indigo-950/70',
    border: 'border-indigo-300 dark:border-indigo-700/80',
    badge: 'bg-indigo-600 text-white',
    text: 'text-indigo-900 dark:text-indigo-200',
    dot: 'bg-indigo-500',
    line: '#6366f1'
  },
  {
    bg: 'bg-rose-50/95 dark:bg-rose-950/70',
    border: 'border-rose-300 dark:border-rose-700/80',
    badge: 'bg-rose-600 text-white',
    text: 'text-rose-900 dark:text-rose-200',
    dot: 'bg-rose-500',
    line: '#f43f5e'
  },
  {
    bg: 'bg-emerald-50/95 dark:bg-emerald-950/70',
    border: 'border-emerald-300 dark:border-emerald-700/80',
    badge: 'bg-emerald-600 text-white',
    text: 'text-emerald-900 dark:text-emerald-200',
    dot: 'bg-emerald-500',
    line: '#10b981'
  },
  {
    bg: 'bg-amber-50/95 dark:bg-amber-950/70',
    border: 'border-amber-300 dark:border-amber-700/80',
    badge: 'bg-amber-600 text-white',
    text: 'text-amber-900 dark:text-amber-200',
    dot: 'bg-amber-500',
    line: '#f59e0b'
  },
  {
    bg: 'bg-violet-50/95 dark:bg-violet-950/70',
    border: 'border-violet-300 dark:border-violet-700/80',
    badge: 'bg-violet-600 text-white',
    text: 'text-violet-900 dark:text-violet-200',
    dot: 'bg-violet-500',
    line: '#8b5cf6'
  },
  {
    bg: 'bg-cyan-50/95 dark:bg-cyan-950/70',
    border: 'border-cyan-300 dark:border-cyan-700/80',
    badge: 'bg-cyan-600 text-white',
    text: 'text-cyan-900 dark:text-cyan-200',
    dot: 'bg-cyan-500',
    line: '#06b6d4'
  }
];

function buildDefaultMindMap(
  title: string,
  keywords: string[] = [],
  cheatSheet: any[] = []
): MindMapData {
  const terms = cheatSheet
    .map((c: any) => c?.term || c?.name)
    .filter(Boolean)
    .slice(0, 4);
  const kws = keywords.filter(Boolean).slice(0, 4);

  return {
    title: title || 'Study Concept Map',
    branches: [
      {
        title: 'Core Concepts',
        subtopics:
          terms.length > 0
            ? terms
            : kws.length > 0
              ? kws
              : ['Primary Definitions', 'Foundational Axioms', 'Core Scope']
      },
      {
        title: 'Key Mechanisms',
        subtopics: ['Input Validation', 'State Transformation', 'Invariant Verification']
      },
      {
        title: 'Tricks & Patterns',
        subtopics: ['Memory Hooks', 'Problem Blueprints', 'Boundary Heuristics']
      },
      {
        title: 'Exam & Pitfall Checks',
        subtopics: ['Edge Cases', 'Common Misconceptions', 'Rapid Review Drills']
      }
    ]
  };
}

function estimateBoxHeight(text: string, charsPerLine: number, basePadding = 26): number {
  const clean = String(text || '').trim();
  if (!clean) return basePadding + 18;
  const words = clean.split(/\s+/);
  let lines = 1;
  let currentLineLen = 0;
  const limit = Math.max(12, charsPerLine);

  for (const word of words) {
    if (word.length > limit) {
      lines += Math.ceil(word.length / limit);
      currentLineLen = word.length % limit;
    } else if (currentLineLen + word.length + (currentLineLen > 0 ? 1 : 0) > limit) {
      lines += 1;
      currentLineLen = word.length;
    } else {
      currentLineLen += word.length + (currentLineLen > 0 ? 1 : 0);
    }
  }

  return basePadding + Math.max(1, lines) * 18;
}

export function StudyPackMindMap({
  mindMap,
  studyPackTitle,
  studyPackSummary,
  keywords = [],
  cheatSheet = [],
  onUpdateMindMap,
  addToast,
  hideHeaderMeta = false,
  onStudyActivity
}: StudyPackMindMapProps) {
  const [localMap, setLocalMap] = useState<MindMapData>(() => {
    if (mindMap && Array.isArray(mindMap.branches) && mindMap.branches.length > 0) {
      return mindMap;
    }
    return buildDefaultMindMap(studyPackTitle, keywords, cheatSheet);
  });

  const [viewMode, setViewMode] = useState<'radial' | 'tree' | 'outline' | 'cards'>('radial');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedNode, setSelectedNode] = useState<{ label: string; detail: string } | null>(null);
  const [expandedBranches, setExpandedBranches] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    const count = mindMap?.branches?.length || 6;
    for (let i = 0; i < count; i++) initial[i] = true;
    return initial;
  });
  const [newSubtopicInputs, setNewSubtopicInputs] = useState<Record<number, string>>({});
  const [newBranchTitle, setNewBranchTitle] = useState('');
  const [isAddingBranch, setIsAddingBranch] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  // Canvas Pan/Zoom state
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 960, h: 600 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0
  });

  useEffect(() => {
    return () => {
      stopTutorSpeech();
    };
  }, []);

  // Lock body scroll and listen for Escape key when in Full Screen mode
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  useEffect(() => {
    setSelectedNode(null);
    if (mindMap && Array.isArray(mindMap.branches) && mindMap.branches.length > 0) {
      setLocalMap(mindMap);
      setExpandedBranches((prev) => {
        const next: Record<number, boolean> = { ...prev };
        mindMap.branches.forEach((_, i) => {
          if (next[i] === undefined) next[i] = true;
        });
        return next;
      });
    } else {
      setLocalMap(buildDefaultMindMap(studyPackTitle, keywords, cheatSheet));
    }
  }, [mindMap, studyPackTitle]);

  const commitMapUpdate = (next: MindMapData) => {
    setLocalMap(next);
    onUpdateMindMap(next);
  };

  const toggleBranch = (idx: number) => {
    if (dragStateRef.current.moved) return;
    stopTutorSpeech();
    const branch = localMap.branches[idx];
    if (branch) {
      const subs = (branch.subtopics || []).join('. ');
      setSelectedNode({
        label: branch.title,
        detail: `${branch.title}. ${subs ? `Key subtopics include: ${subs}.` : ''}`
      });
    }
    setExpandedBranches((prev) => ({ ...prev, [idx]: prev[idx] === false }));
  };

  const handleSelectSubtopic = (branchTitle: string, subText: string) => {
    if (dragStateRef.current.moved) return;
    stopTutorSpeech();
    setSelectedNode({
      label: subText,
      detail: `${subText} — under ${branchTitle} in ${localMap.title}.`
    });
  };

  const handleSelectRoot = () => {
    if (dragStateRef.current.moved) return;
    stopTutorSpeech();
    setSelectedNode({
      label: localMap.title,
      detail: `Central Topic: ${localMap.title}. Covers ${localMap.branches.length} primary branches.`
    });
  };

  const buildMindMapSpeechText = () => {
    if (selectedNode) {
      return selectedNode.detail;
    }
    const parts = [`Mind Map for ${localMap.title}.`];
    (localMap.branches || []).forEach((branch, idx) => {
      const subText = (branch.subtopics || []).join(', ');
      parts.push(`Branch ${idx + 1}: ${branch.title}.${subText ? ` Includes ${subText}.` : ''}`);
    });
    return parts.join(' ');
  };

  const allExpanded = localMap.branches.every((_, idx) => expandedBranches[idx] !== false);

  const handleToggleAllBranches = () => {
    const nextVal = !allExpanded;
    const next: Record<number, boolean> = {};
    localMap.branches.forEach((_, idx) => {
      next[idx] = nextVal;
    });
    setExpandedBranches(next);
  };

  const handleAddSubtopic = (branchIdx: number) => {
    const val = (newSubtopicInputs[branchIdx] || '').trim();
    if (!val) return;
    const nextBranches = localMap.branches.map((b, i) =>
      i === branchIdx ? { ...b, subtopics: [...(b.subtopics || []), val] } : b
    );
    commitMapUpdate({ ...localMap, branches: nextBranches });
    setNewSubtopicInputs((prev) => ({ ...prev, [branchIdx]: '' }));
    addToast('Subtopic added to Mind Map!', 'success');
  };

  const handleRemoveSubtopic = (branchIdx: number, subIdx: number) => {
    const nextBranches = localMap.branches.map((b, i) =>
      i === branchIdx
        ? { ...b, subtopics: b.subtopics.filter((_, sI) => sI !== subIdx) }
        : b
    );
    commitMapUpdate({ ...localMap, branches: nextBranches });
  };

  const handleAddBranch = () => {
    const title = newBranchTitle.trim();
    if (!title) return;
    const nextBranches = [
      ...localMap.branches,
      { title, subtopics: ['Key concept 1', 'Practical application'] }
    ];
    const nextIdx = nextBranches.length - 1;
    commitMapUpdate({ ...localMap, branches: nextBranches });
    setExpandedBranches((prev) => ({ ...prev, [nextIdx]: true }));
    setNewBranchTitle('');
    setIsAddingBranch(false);
    addToast(`Added branch "${title}" to Mind Map!`, 'success');
  };

  const handleRemoveBranch = (branchIdx: number) => {
    if (localMap.branches.length <= 1) {
      addToast('Mind map must keep at least one branch.', 'info');
      return;
    }
    const nextBranches = localMap.branches.filter((_, i) => i !== branchIdx);
    commitMapUpdate({ ...localMap, branches: nextBranches });
  };

  const handleRegenerateWithAI = async () => {
    stopTutorSpeech();
    setSelectedNode(null);
    setRegenerating(true);
    try {
      const res = await apiPost('/api/ai/mindmap', {
        topic: studyPackTitle,
        context: studyPackSummary
      });
      if (res.success && res.data && Array.isArray(res.data.branches)) {
        commitMapUpdate(res.data);
        const exp: Record<number, boolean> = {};
        res.data.branches.forEach((_: any, i: number) => {
          exp[i] = true;
        });
        setExpandedBranches(exp);
        onStudyActivity?.();
        addToast('AI Mind Map regenerated from your Study Pack!', 'success');
      } else {
        addToast(res.error || 'Could not regenerate mind map.', 'error');
      }
    } catch {
      addToast('Failed to regenerate mind map.', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const handleDownloadMarkdown = () => {
    const mdLines = [`# Mind Map: ${localMap.title}`, ''];
    localMap.branches.forEach((b) => {
      mdLines.push(`## ${b.title}`);
      (b.subtopics || []).forEach((s) => {
        mdLines.push(`- ${s}`);
      });
      mdLines.push('');
    });
    const blob = new Blob([mdLines.join('\n')], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = (localMap.title || 'mindmap').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `${slug}-mindmap.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast('Mind Map outline exported as Markdown (.md)!', 'success');
  };

  // Compute widescreen-optimized Mind Map geometry:
  // - 'radial' mode: Central Topic in the middle, branches balanced Left & Right (ideal for desktop & Full Screen!)
  // - 'tree' mode: Left-to-Right hierarchical tree
  const isCompactViewport = containerSize.w < 640;
  const isCanvasView = viewMode === 'radial' || viewMode === 'tree';

  const layout = useMemo(() => {
    const rootWidth = isCompactViewport ? 180 : 216;
    const branchWidth = isCompactViewport ? 186 : 212;
    const subWidth = isCompactViewport ? 200 : 232;

    const rootChars = isCompactViewport ? 20 : 24;
    const branchChars = isCompactViewport ? 20 : 23;
    const subChars = isCompactViewport ? 23 : 28;

    const colGap = isCompactViewport ? 48 : 64;
    const rowGap = 10;
    const branchGap = 20;
    const padX = 32;
    const padY = 28;

    const rootH = estimateBoxHeight(localMap.title, rootChars, 42);

    interface PositionedSub {
      text: string;
      x: number;
      y: number;
      w: number;
      h: number;
    }

    interface PositionedBranch {
      bIdx: number;
      title: string;
      side: 'left' | 'right';
      isExpanded: boolean;
      subCount: number;
      x: number;
      y: number;
      w: number;
      h: number;
      subs: PositionedSub[];
      color: (typeof BRANCH_COLORS)[number];
    }

    // Helper to measure a list of branches vertically
    const measureSideBranches = (
      branchEntries: Array<{ branch: MindMapBranch; bIdx: number }>,
      side: 'left' | 'right',
      branchX: number,
      subX: number
    ) => {
      const items: Array<{
        bIdx: number;
        title: string;
        side: 'left' | 'right';
        isExpanded: boolean;
        subCount: number;
        relBranchY: number;
        groupHeight: number;
        w: number;
        h: number;
        subs: Array<{ text: string; relY: number; w: number; h: number }>;
        color: (typeof BRANCH_COLORS)[number];
      }> = [];

      let cursorY = 0;

      branchEntries.forEach(({ branch, bIdx }) => {
        const isExpanded = expandedBranches[bIdx] !== false;
        const color = BRANCH_COLORS[bIdx % BRANCH_COLORS.length];
        const subs = branch.subtopics || [];
        const branchBoxH = estimateBoxHeight(branch.title, branchChars, 32);

        if (!isExpanded || subs.length === 0) {
          items.push({
            bIdx,
            title: branch.title,
            side,
            isExpanded,
            subCount: subs.length,
            relBranchY: cursorY,
            groupHeight: branchBoxH,
            w: branchWidth,
            h: branchBoxH,
            subs: [],
            color
          });
          cursorY += branchBoxH + branchGap;
          return;
        }

        const subStartY = cursorY;
        const relSubs: Array<{ text: string; relY: number; w: number; h: number }> = [];
        let subCursorY = subStartY;

        subs.forEach((subText) => {
          const subH = estimateBoxHeight(subText, subChars, 20);
          relSubs.push({
            text: subText,
            relY: subCursorY,
            w: subWidth,
            h: subH
          });
          subCursorY += subH + rowGap;
        });

        const subGroupHeight = Math.max(branchBoxH, subCursorY - rowGap - subStartY);
        const relBranchY = subStartY + (subGroupHeight - branchBoxH) / 2;

        items.push({
          bIdx,
          title: branch.title,
          side,
          isExpanded,
          subCount: subs.length,
          relBranchY,
          groupHeight: subGroupHeight,
          w: branchWidth,
          h: branchBoxH,
          subs: relSubs,
          color
        });

        cursorY = subStartY + subGroupHeight + branchGap;
      });

      const totalSideHeight = items.length > 0 ? cursorY - branchGap : 0;

      const materialize = (offsetY: number): PositionedBranch[] =>
        items.map((item) => ({
          bIdx: item.bIdx,
          title: item.title,
          side: item.side,
          isExpanded: item.isExpanded,
          subCount: item.subCount,
          x: branchX,
          y: offsetY + item.relBranchY,
          w: item.w,
          h: item.h,
          subs: item.subs.map((s) => ({
            text: s.text,
            x: subX,
            y: offsetY + s.relY,
            w: s.w,
            h: s.h
          })),
          color: item.color
        }));

      return { totalSideHeight, materialize, hasExpandedSubs: items.some((i) => i.subs.length > 0) };
    };

    // BILATERAL RADIAL LAYOUT (Default — splits branches evenly Left & Right around Central Topic)
    if (viewMode === 'radial' && localMap.branches.length > 1) {
      const rightEntries: Array<{ branch: MindMapBranch; bIdx: number }> = [];
      const leftEntries: Array<{ branch: MindMapBranch; bIdx: number }> = [];

      localMap.branches.forEach((branch, bIdx) => {
        if (bIdx % 2 === 0) {
          rightEntries.push({ branch, bIdx });
        } else {
          leftEntries.push({ branch, bIdx });
        }
      });

      const leftHasExpandedSubs = leftEntries.some(
        ({ branch, bIdx }) => expandedBranches[bIdx] !== false && (branch.subtopics?.length || 0) > 0
      );
      const rightHasExpandedSubs = rightEntries.some(
        ({ branch, bIdx }) => expandedBranches[bIdx] !== false && (branch.subtopics?.length || 0) > 0
      );

      const leftSubX = padX;
      const leftBranchX = leftHasExpandedSubs ? leftSubX + subWidth + colGap : padX;
      const rootX = leftBranchX + branchWidth + colGap;
      const rightBranchX = rootX + rootWidth + colGap;
      const rightSubX = rightBranchX + branchWidth + colGap;

      const leftMeasured = measureSideBranches(leftEntries, 'left', leftBranchX, leftSubX);
      const rightMeasured = measureSideBranches(rightEntries, 'right', rightBranchX, rightSubX);

      const maxContentH = Math.max(
        rootH,
        leftMeasured.totalSideHeight,
        rightMeasured.totalSideHeight
      );
      const worldHeight = maxContentH + padY * 2;

      const leftOffsetY = padY + (maxContentH - leftMeasured.totalSideHeight) / 2;
      const rightOffsetY = padY + (maxContentH - rightMeasured.totalSideHeight) / 2;
      const rootY = padY + (maxContentH - rootH) / 2;

      const branchesLayout = [
        ...rightMeasured.materialize(rightOffsetY),
        ...leftMeasured.materialize(leftOffsetY)
      ].sort((a, b) => a.bIdx - b.bIdx);

      const worldWidth =
        (rightHasExpandedSubs ? rightSubX + subWidth : rightBranchX + branchWidth) + padX;

      return {
        root: { x: rootX, y: rootY, w: rootWidth, h: rootH, title: localMap.title },
        branches: branchesLayout,
        worldWidth,
        worldHeight
      };
    }

    // STANDARD LEFT-TO-RIGHT TREE LAYOUT
    const rootX = padX;
    const branchX = rootX + rootWidth + colGap;
    const subX = branchX + branchWidth + colGap;

    const allEntries = localMap.branches.map((branch, bIdx) => ({ branch, bIdx }));
    const rightMeasured = measureSideBranches(allEntries, 'right', branchX, subX);
    const maxContentH = Math.max(rootH, rightMeasured.totalSideHeight);
    const worldHeight = maxContentH + padY * 2;
    const rightOffsetY = padY + (maxContentH - rightMeasured.totalSideHeight) / 2;
    const rootY = padY + (maxContentH - rootH) / 2;

    const worldWidth =
      (rightMeasured.hasExpandedSubs ? subX + subWidth : branchX + branchWidth) + padX;

    return {
      root: { x: rootX, y: rootY, w: rootWidth, h: rootH, title: localMap.title },
      branches: rightMeasured.materialize(rightOffsetY),
      worldWidth,
      worldHeight
    };
  }, [localMap, expandedBranches, isCompactViewport, viewMode]);

  const fitToScreen = useCallback(
    (overrideW?: number, overrideH?: number) => {
      const el = canvasContainerRef.current;
      const cw = overrideW ?? el?.clientWidth ?? containerSize.w;
      const ch = overrideH ?? el?.clientHeight ?? containerSize.h;
      if (cw <= 0 || ch <= 0) return;

      const padX = cw < 640 ? 20 : isFullscreen ? 48 : 32;
      const padY = ch < 500 ? 20 : isFullscreen ? 48 : 32;
      const scaleX = (cw - padX) / Math.max(1, layout.worldWidth);
      const scaleY = (ch - padY) / Math.max(1, layout.worldHeight);
      const maxZoom = isFullscreen ? 1.35 : 1.15;
      const minZoom = cw < 480 ? 0.42 : 0.45;
      const nextZoom = Math.min(maxZoom, Math.max(minZoom, Math.min(scaleX, scaleY)));
      const scaledW = layout.worldWidth * nextZoom;
      const scaledH = layout.worldHeight * nextZoom;

      setZoom(Number(nextZoom.toFixed(3)));
      setPan({
        x: Math.round((cw - scaledW) / 2),
        y: Math.round((ch - scaledH) / 2)
      });
    },
    [layout.worldWidth, layout.worldHeight, containerSize.w, containerSize.h, isFullscreen]
  );

  const focusReadableZoom = useCallback(() => {
    const el = canvasContainerRef.current;
    const cw = el?.clientWidth ?? containerSize.w;
    const ch = el?.clientHeight ?? containerSize.h;
    const targetZoom = cw < 640 ? 0.85 : 1;
    const rootCenterX = layout.root.x + layout.root.w / 2;
    const rootCenterY = layout.root.y + layout.root.h / 2;
    setZoom(targetZoom);
    setPan({
      x: Math.round(cw / 2 - rootCenterX * targetZoom),
      y: Math.round(ch / 2 - rootCenterY * targetZoom)
    });
  }, [containerSize.w, containerSize.h, layout.root.x, layout.root.w, layout.root.y, layout.root.h]);

  // Observe container resize & window resize to auto-center and auto-scale
  useEffect(() => {
    if (!isCanvasView) return;
    const el = canvasContainerRef.current;
    if (!el) return;

    const updateSizeAndFit = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (cw > 0 && ch > 0) {
        setContainerSize({ w: cw, h: ch });
        fitToScreen(cw, ch);
      }
    };

    updateSizeAndFit();
    const rafId = requestAnimationFrame(updateSizeAndFit);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setContainerSize({ w: width, h: height });
          fitToScreen(width, height);
        }
      }
    });
    observer.observe(el);
    window.addEventListener('resize', updateSizeAndFit);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('resize', updateSizeAndFit);
    };
  }, [isCanvasView, isFullscreen, fitToScreen]);

  // Also auto-fit whenever tree data or expanded branch state changes
  useEffect(() => {
    if (isCanvasView) {
      fitToScreen();
    }
  }, [isCanvasView, layout.worldWidth, layout.worldHeight, fitToScreen]);

  const handleZoomBy = useCallback(
    (delta: number, centerX?: number, centerY?: number) => {
      const cw = canvasContainerRef.current?.clientWidth || containerSize.w;
      const ch = canvasContainerRef.current?.clientHeight || containerSize.h;
      setZoom((prevZoom) => {
        const nextZoom = Math.min(2.2, Math.max(0.3, Number((prevZoom + delta).toFixed(2))));
        const ratio = nextZoom / prevZoom;
        const cx = centerX ?? cw / 2;
        const cy = centerY ?? ch / 2;
        setPan((prevPan) => ({
          x: Math.round(cx - (cx - prevPan.x) * ratio),
          y: Math.round(cy - (cy - prevPan.y) * ratio)
        }));
        return nextZoom;
      });
    },
    [containerSize.w, containerSize.h]
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || isFullscreen) {
      e.preventDefault();
      const rect = canvasContainerRef.current?.getBoundingClientRect();
      const cx = rect ? e.clientX - rect.left : undefined;
      const cy = rect ? e.clientY - rect.top : undefined;
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      handleZoomBy(delta, cx, cy);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-hud-control="true"], input')) return;
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragStateRef.current.moved = true;
      if (!isDragging) setIsDragging(true);
    }
    if (dragStateRef.current.moved) {
      setPan({
        x: dragStateRef.current.originX + dx,
        y: dragStateRef.current.originY + dy
      });
    }
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
    if (isDragging) setIsDragging(false);
    setTimeout(() => {
      dragStateRef.current.moved = false;
    }, 40);
  };

  const toggleFullscreenMode = () => {
    setIsFullscreen((prev) => !prev);
  };

  const mindMapBody = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[9999] w-screen h-[100dvh] bg-[#DFF6F0] dark:bg-black p-3 sm:p-5 flex flex-col gap-3 overflow-hidden'
          : 'w-full space-y-4 min-w-0 max-w-full overflow-hidden'
      }
    >
      {/* Structured 2-Row Header Toolbar (Prevents any text squishing on desktop or mobile) */}
      <div
        className={`w-full flex flex-col gap-3 border-b border-[#BEEAE0] dark:border-[#12332D] pb-3.5 shrink-0 ${
          isFullscreen
            ? 'bg-white dark:bg-[#061210] px-4 py-3.5 rounded-2xl border shadow-md'
            : ''
        }`}
      >
        {/* Row 1: Title & Primary Actions */}
        <div className="w-full flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          {(!hideHeaderMeta || isFullscreen) && (
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold text-[#2B8A7A] dark:text-[#6DD5C4] uppercase tracking-widest">
                  Visual Knowledge Graph
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#14594E] dark:text-[#6DD5C4] border border-[#BEEAE0] dark:border-[#12332D]">
                  {localMap.branches.length} Branches ·{' '}
                  {localMap.branches.reduce((acc, b) => acc + (b.subtopics?.length || 0), 0)} Nodes
                </span>
                {isFullscreen && (
                  <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold">
                    Full Screen Mode · Press Esc to Exit
                  </span>
                )}
              </div>
              <h4 className="text-base sm:text-lg font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2 leading-snug">
                <Network className="w-4 h-4 sm:w-5 sm:h-5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                <span>{localMap.title || 'Study Pack Interactive Mind Map'}</span>
              </h4>
              <p className="text-xs text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                Click any branch node to expand or collapse subtopics, drag to pan, scroll to zoom, or switch between Radial Map, Tree Map, Outline, and Branch Editor.
              </p>
            </div>
          )}

          {/* Primary Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <TutorVoiceBar
              sourceId={`mindmap-${studyPackTitle}`}
              getText={buildMindMapSpeechText}
              compact
            />

            <button
              type="button"
              onClick={handleRegenerateWithAI}
              disabled={regenerating}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 disabled:opacity-50 text-black text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-sm"
            >
              {regenerating ? (
                <div className="w-3.5 h-3.5 border-2 border-black border-t-transparent rounded-full animate-spin shrink-0" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{regenerating ? 'Regenerating...' : 'AI Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreenMode}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 border ${
                isFullscreen
                  ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500 shadow-sm'
                  : 'bg-white dark:bg-[#0A1B18] border-[#6DD5C4]/60 dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#6DD5C4]'
              }`}
              title={isFullscreen ? 'Exit Full Screen (Esc)' : 'Open Mind Map in Full Screen Mode'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Exit Full Screen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 shrink-0 text-[#2B8A7A] dark:text-[#6DD5C4]" />
                  <span>Full Screen</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Row 2: View Switcher & Canvas Controls */}
        <div className="w-full flex flex-wrap items-center justify-between gap-2 pt-1">
          {/* Layout & View Mode Switcher */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D]">
            <button
              type="button"
              onClick={() => setViewMode('radial')}
              className={`min-h-[32px] px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                viewMode === 'radial'
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm'
                  : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
              }`}
              title="Centered Radial Mind Map (Balanced Left & Right branches for Desktop & Full Screen)"
            >
              <Network className="w-3.5 h-3.5 shrink-0" />
              <span>Radial Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={`min-h-[32px] px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                viewMode === 'tree'
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm'
                  : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
              }`}
              title="Left-to-Right Tree Layout"
            >
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              <span>Tree View</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('outline')}
              className={`min-h-[32px] px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                viewMode === 'outline'
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm'
                  : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
              }`}
              title="Structured Hierarchical Outline Cards"
            >
              <ListTree className="w-3.5 h-3.5 shrink-0" />
              <span>Outline</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`min-h-[32px] px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                viewMode === 'cards'
                  ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-sm'
                  : 'font-semibold text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>Edit Branches</span>
            </button>
          </div>

          {/* Right-side Zoom & Branch Management Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            {isCanvasView && (
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#DFF6F0] dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D]">
                <button
                  type="button"
                  onClick={() => handleZoomBy(-0.15)}
                  className="min-h-[30px] px-2 py-1 rounded-lg text-xs font-semibold text-[#072621] dark:text-[#DFF6F0] hover:bg-white dark:hover:bg-[#0D2420] flex items-center gap-1 cursor-pointer active:scale-95"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={focusReadableZoom}
                  className="min-h-[30px] px-2 py-1 rounded-lg text-xs font-mono font-bold text-[#072621] dark:text-[#6DD5C4] hover:bg-white dark:hover:bg-[#0D2420] tabular-nums cursor-pointer"
                  title="Click for 100% readable scale"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomBy(0.15)}
                  className="min-h-[30px] px-2 py-1 rounded-lg text-xs font-semibold text-[#072621] dark:text-[#DFF6F0] hover:bg-white dark:hover:bg-[#0D2420] flex items-center gap-1 cursor-pointer active:scale-95"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => fitToScreen()}
                  className="min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-bold bg-white dark:bg-[#061210] text-[#14594E] dark:text-[#6DD5C4] border border-[#6DD5C4]/40 dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] flex items-center gap-1 cursor-pointer active:scale-95"
                  title="Fit entire Mind Map inside viewport"
                >
                  <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                  <span>Fit</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleToggleAllBranches}
              className="min-h-[34px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
            >
              <ChevronsUpDown className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
              <span>{allExpanded ? 'Collapse All' : 'Expand All'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddingBranch((v) => !v)}
              className="min-h-[34px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A1B18] border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
            >
              <Plus className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
              <span>Add Branch</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="min-h-[34px] px-3 py-1.5 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#0A1B18] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-[#072621] dark:text-[#DFF6F0] text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
              title="Download Mind Map Outline"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Export .md</span>
            </button>
          </div>
        </div>
      </div>

      {/* Add New Branch Inline Form */}
      {isAddingBranch && (
        <div className="p-3.5 rounded-2xl bg-[#DFF6F0]/70 dark:bg-[#061210] border border-[#6DD5C4]/60 dark:border-[#12332D] flex flex-wrap items-center gap-2 animate-in fade-in duration-150 shrink-0">
          <input
            type="text"
            value={newBranchTitle}
            onChange={(e) => setNewBranchTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddBranch()}
            placeholder="Enter new Mind Map branch title (e.g. Time Complexity, Real-world Cases)..."
            className="flex-1 min-w-[200px] rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#0A1B18] text-[#072621] dark:text-[#DFF6F0] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#6DD5C4]"
          />
          <button
            type="button"
            onClick={handleAddBranch}
            disabled={!newBranchTitle.trim()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] hover:brightness-105 disabled:opacity-50 text-black text-xs font-bold flex items-center gap-1 cursor-pointer active:scale-95"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Create Branch</span>
          </button>
          <button
            type="button"
            onClick={() => setIsAddingBranch(false)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] text-xs font-medium text-[#2E5E55] dark:text-[#8FB3AA] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Selected Node Inspector Banner */}
      {selectedNode && isCanvasView && (
        <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#061210] border border-[#6DD5C4]/60 dark:border-[#12332D] flex items-center justify-between gap-3 text-xs shrink-0 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="w-2 h-2 rounded-full bg-[#2B8A7A] dark:bg-[#6DD5C4] shrink-0" />
            <div className="min-w-0 flex-1">
              <strong className="text-[#072621] dark:text-[#DFF6F0]">{selectedNode.label}: </strong>
              <span className="text-[#2E5E55] dark:text-[#8FB3AA]">{selectedNode.detail}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedNode(null)}
            className="p-1 rounded-lg text-[#2E5E55] dark:text-[#8FB3AA] hover:text-[#072621] dark:hover:text-[#DFF6F0] shrink-0 cursor-pointer"
            title="Clear selection"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area: Radial/Tree Canvas, Outline, or Branch Editor Grid */}
      {isCanvasView ? (
        <div
          ref={canvasContainerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onWheel={handleWheel}
          className={`w-full max-w-full overflow-hidden relative rounded-2xl bg-[#DFF6F0]/60 dark:bg-black border border-[#BEEAE0] dark:border-[#12332D] select-none touch-none cursor-grab active:cursor-grabbing ${
            isFullscreen
              ? 'flex-1 min-h-0'
              : 'h-[68dvh] min-h-[460px] md:h-[calc(100dvh-16.5rem)] md:min-h-[560px]'
          }`}
          style={{
            backgroundImage: 'radial-gradient(rgba(43, 138, 122, 0.28) 1px, transparent 1px)',
            backgroundSize: '22px 22px'
          }}
        >
          {/* Bottom-Left Helper Pill */}
          <div className="absolute bottom-3 left-3 z-20 px-3 py-1.5 rounded-xl bg-white/95 dark:bg-[#061210]/95 border border-[#BEEAE0] dark:border-[#12332D] text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] pointer-events-none hidden sm:flex items-center gap-1.5 shadow-sm">
            <span>
              Click branch to expand/collapse · Drag to pan ·{' '}
              {isFullscreen ? 'Scroll wheel to zoom' : 'Ctrl+Scroll to zoom'}
            </span>
          </div>

          {/* Floating Bottom-Right Canvas Controls */}
          <div
            data-hud-control="true"
            className="absolute bottom-3 right-3 z-20 flex items-center gap-1 p-1.5 rounded-2xl bg-white/95 dark:bg-[#061210]/95 backdrop-blur-md border border-[#BEEAE0] dark:border-[#12332D] shadow-lg"
          >
            <button
              type="button"
              onClick={() => handleZoomBy(-0.15)}
              className="min-h-[34px] min-w-[34px] p-1.5 rounded-xl text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] flex items-center justify-center cursor-pointer active:scale-95"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={focusReadableZoom}
              className="min-h-[34px] px-2 py-1 rounded-xl text-xs font-mono font-bold text-[#072621] dark:text-[#6DD5C4] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] tabular-nums cursor-pointer"
              title="Readable 100% Zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => handleZoomBy(0.15)}
              className="min-h-[34px] min-w-[34px] p-1.5 rounded-xl text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] flex items-center justify-center cursor-pointer active:scale-95"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-[#BEEAE0] dark:bg-[#12332D] mx-0.5" />
            <button
              type="button"
              onClick={() => fitToScreen()}
              className="min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-bold text-[#14594E] dark:text-[#6DD5C4] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] flex items-center gap-1 cursor-pointer active:scale-95"
              title="Fit Entire Mind Map"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Fit</span>
            </button>
            <button
              type="button"
              onClick={toggleFullscreenMode}
              className="min-h-[34px] px-3 py-1 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
              title={isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Exit Full Screen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Full Screen</span>
                </>
              )}
            </button>
          </div>

          {/* Scaled & Panned World Layer */}
          <div
            style={{
              width: layout.worldWidth,
              height: layout.worldHeight,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
              transition: isDragging ? 'none' : 'transform 160ms ease-out'
            }}
            className="absolute top-0 left-0"
          >
            {/* Smooth Bezier SVG Edges (Supports both Left & Right branches) */}
            <svg
              width={layout.worldWidth}
              height={layout.worldHeight}
              className="absolute inset-0 pointer-events-none"
            >
              {layout.branches.map((branch) => {
                const isLeft = branch.side === 'left';
                const rX = isLeft ? layout.root.x : layout.root.x + layout.root.w;
                const rY = layout.root.y + layout.root.h / 2;
                const bX = isLeft ? branch.x + branch.w : branch.x;
                const bY = branch.y + branch.h / 2;
                const c1X = rX + (bX - rX) * 0.5;
                const rootPath = `M ${rX} ${rY} C ${c1X} ${rY}, ${c1X} ${bY}, ${bX} ${bY}`;

                return (
                  <g key={`edges-${branch.bIdx}`}>
                    <path
                      d={rootPath}
                      fill="none"
                      stroke={branch.color.line}
                      strokeWidth={2.6}
                      strokeOpacity={0.85}
                    />
                    {branch.isExpanded &&
                      branch.subs.map((sub, sIdx) => {
                        const sStartX = isLeft ? branch.x : branch.x + branch.w;
                        const sStartY = branch.y + branch.h / 2;
                        const sEndX = isLeft ? sub.x + sub.w : sub.x;
                        const sEndY = sub.y + sub.h / 2;
                        const scX = sStartX + (sEndX - sStartX) * 0.5;
                        const subPath = `M ${sStartX} ${sStartY} C ${scX} ${sStartY}, ${scX} ${sEndY}, ${sEndX} ${sEndY}`;
                        return (
                          <path
                            key={`edge-${branch.bIdx}-${sIdx}`}
                            d={subPath}
                            fill="none"
                            stroke={branch.color.line}
                            strokeWidth={1.9}
                            strokeOpacity={0.65}
                          />
                        );
                      })}
                  </g>
                );
              })}
            </svg>

            {/* Central Topic Root Node */}
            <button
              type="button"
              onClick={handleSelectRoot}
              style={{
                left: layout.root.x,
                top: layout.root.y,
                width: layout.root.w,
                minHeight: layout.root.h
              }}
              className="absolute whitespace-normal break-words text-xs sm:text-sm p-3 leading-snug rounded-2xl bg-gradient-to-br from-[#6DD5C4] to-[#2B8A7A] text-black font-bold shadow-lg shadow-[#2B8A7A]/30 border-2 border-white/50 flex flex-col justify-center text-center items-center cursor-pointer"
              title="Click to select Central Topic for full Mind Map audio"
            >
              <span className="text-[9px] uppercase tracking-widest opacity-80 font-extrabold mb-0.5">
                Central Topic
              </span>
              <span className="break-words">{layout.root.title}</span>
            </button>

            {/* Interactive Branch & Subtopic Nodes */}
            {layout.branches.map((branch) => {
              const isLeft = branch.side === 'left';
              return (
                <React.Fragment key={`branch-group-${branch.bIdx}`}>
                  <button
                    type="button"
                    onClick={() => toggleBranch(branch.bIdx)}
                    style={{
                      left: branch.x,
                      top: branch.y,
                      width: branch.w,
                      minHeight: branch.h
                    }}
                    className={`absolute whitespace-normal break-words text-xs sm:text-[13px] p-2.5 leading-snug rounded-xl border text-left shadow-sm hover:shadow-md transition-all cursor-pointer active:scale-95 flex items-center justify-between gap-2 ${branch.color.bg} ${branch.color.border} ${
                      selectedNode?.label === branch.title ? 'ring-2 ring-[#6DD5C4]' : ''
                    }`}
                    title={branch.isExpanded ? 'Click to collapse branch' : 'Click to expand branch'}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 ${branch.color.badge}`}
                      >
                        {branch.bIdx + 1}
                      </span>
                      <span className={`font-bold break-words min-w-0 ${branch.color.text}`}>
                        {branch.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 text-[#2E5E55] dark:text-[#8FB3AA]">
                      {!branch.isExpanded && branch.subCount > 0 && (
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/90 dark:bg-[#061210]/95">
                          +{branch.subCount}
                        </span>
                      )}
                      {branch.isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : isLeft ? (
                        <ChevronLeft className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </div>
                  </button>

                  {branch.isExpanded &&
                    branch.subs.map((sub, sIdx) => (
                      <button
                        type="button"
                        key={`sub-${branch.bIdx}-${sIdx}`}
                        onClick={() => handleSelectSubtopic(branch.title, sub.text)}
                        style={{
                          left: sub.x,
                          top: sub.y,
                          width: sub.w,
                          minHeight: sub.h
                        }}
                        className={`absolute whitespace-normal break-words text-xs p-2 leading-snug rounded-xl bg-white dark:bg-[#061210] dark:hover:bg-[#0D2420] border text-left text-[#072621] dark:text-[#DFF6F0] shadow-xs flex items-start gap-2 cursor-pointer hover:border-[#6DD5C4] transition-colors ${
                          selectedNode?.label === sub.text
                            ? 'border-[#6DD5C4] ring-2 ring-[#6DD5C4]/40'
                            : 'border-[#BEEAE0] dark:border-[#12332D]'
                        }`}
                        title="Click node to focus for Tutor Voice"
                      >
                        <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${branch.color.dot}`} />
                        <span className="break-words min-w-0 flex-1">{sub.text}</span>
                      </button>
                    ))}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'outline' ? (
        /* Responsive Hierarchical Outline View */
        <div
          className={`space-y-3 min-w-0 max-w-full ${
            isFullscreen ? 'flex-1 overflow-y-auto pr-1' : ''
          }`}
        >
          <div className="p-4 rounded-2xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black shadow-sm flex items-center justify-between gap-3 flex-wrap">
            <div>
              <span className="text-[10px] uppercase tracking-widest font-bold opacity-75 block">
                Central Topic
              </span>
              <h5 className="text-sm sm:text-base font-bold break-words">{localMap.title}</h5>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-black/15 text-black text-xs font-bold">
              {localMap.branches.length} Branches
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {localMap.branches.map((branch, bIdx) => {
              const palette = BRANCH_COLORS[bIdx % BRANCH_COLORS.length];
              const isExpanded = expandedBranches[bIdx] !== false;
              return (
                <div
                  key={bIdx}
                  className={`rounded-2xl border overflow-hidden transition-all ${palette.bg} ${palette.border}`}
                >
                  <button
                    type="button"
                    onClick={() => toggleBranch(bIdx)}
                    className="w-full p-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${palette.badge}`}
                      >
                        {bIdx + 1}
                      </span>
                      <span className={`font-bold text-xs sm:text-sm break-words ${palette.text}`}>
                        {branch.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/90 dark:bg-[#061210] text-[#2E5E55] dark:text-[#8FB3AA]">
                        {(branch.subtopics || []).length}
                      </span>
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-[#2E5E55] dark:text-[#8FB3AA]" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#2E5E55] dark:text-[#8FB3AA]" />
                      )}
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="px-3.5 pb-3.5 pt-1 space-y-1.5">
                      {(branch.subtopics || []).map((sub, sIdx) => (
                        <button
                          type="button"
                          key={sIdx}
                          onClick={() => handleSelectSubtopic(branch.title, sub)}
                          className={`w-full text-left text-xs text-[#072621] dark:text-[#DFF6F0] flex items-start gap-2.5 bg-white/95 dark:bg-[#061210] border px-3 py-2 rounded-xl transition-colors cursor-pointer ${
                            selectedNode?.label === sub
                              ? 'border-[#6DD5C4] ring-1 ring-[#6DD5C4]'
                              : 'border-transparent dark:border-[#12332D]'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full mt-1 shrink-0 ${palette.dot}`} />
                          <span className="break-words min-w-0 flex-1 leading-relaxed">{sub}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Branch Editor Grid View (Add / Remove Branches & Subtopics cleanly) */
        <div
          className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0 max-w-full ${
            isFullscreen ? 'flex-1 overflow-y-auto pr-1' : ''
          }`}
        >
          {localMap.branches.map((branch, bIdx) => {
            const palette = BRANCH_COLORS[bIdx % BRANCH_COLORS.length];
            return (
              <div
                key={bIdx}
                className={`p-4 rounded-2xl border space-y-3 shadow-sm min-w-0 max-w-full overflow-hidden ${palette.bg} ${palette.border}`}
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <h5
                    className={`text-xs font-bold uppercase tracking-wider break-words min-w-0 flex-1 ${palette.text}`}
                  >
                    {bIdx + 1}. {branch.title}
                  </h5>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/90 dark:bg-[#061210] text-[#2E5E55] dark:text-[#8FB3AA]">
                      {branch.subtopics?.length || 0} nodes
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveBranch(bIdx)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Delete branch"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <ul className="space-y-1.5">
                  {(branch.subtopics || []).map((sub, sIdx) => (
                    <li
                      key={sIdx}
                      className="text-xs text-[#072621] dark:text-[#DFF6F0] flex items-center justify-between gap-2 bg-white/90 dark:bg-[#061210] border border-transparent dark:border-[#12332D] px-3 py-1.5 rounded-lg min-w-0"
                    >
                      <span className="flex items-start gap-2 min-w-0 flex-1">
                        <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${palette.dot}`} />
                        <span className="whitespace-normal break-words min-w-0">{sub}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSubtopic(bIdx, sIdx)}
                        className="text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                        title="Remove subtopic"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap sm:flex-nowrap gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newSubtopicInputs[bIdx] || ''}
                    onChange={(e) =>
                      setNewSubtopicInputs((prev) => ({ ...prev, [bIdx]: e.target.value }))
                    }
                    onKeyDown={(e) => e.key === 'Enter' && handleAddSubtopic(bIdx)}
                    placeholder="Add concept node..."
                    className="flex-1 min-w-0 rounded-lg border border-[#BEEAE0] dark:border-[#12332D] bg-white dark:bg-[#061210] text-[#072621] dark:text-[#DFF6F0] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddSubtopic(bIdx)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer active:scale-95 shrink-0 ${palette.badge}`}
                  >
                    + Add
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(mindMapBody, document.body);
  }

  return mindMapBody;
}
