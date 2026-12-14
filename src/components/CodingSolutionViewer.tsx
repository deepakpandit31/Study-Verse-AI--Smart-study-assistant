import React, { useState } from 'react';
import { 
  Code2, 
  Copy, 
  Check, 
  Download, 
  Terminal, 
  FileCode, 
  Clock, 
  Layers, 
  Sparkles,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { TutorVoiceBar } from './TutorVoiceBar';

interface CodingSolutionViewerProps {
  result: string;
  query: string;
  addToast: any;
}

export function CodingSolutionViewer({ result, query, addToast }: CodingSolutionViewerProps) {
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedSnippetIdx, setCopiedSnippetIdx] = useState<number | null>(null);

  // Helper to extract language and code snippets
  const extractCodeSnippets = (text: string) => {
    const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    const snippets: Array<{ lang: string; code: string; index: number }> = [];
    let match;
    let idx = 0;
    while ((match = regex.exec(text)) !== null) {
      snippets.push({
        lang: match[1] || 'typescript',
        code: match[2].trim(),
        index: idx++
      });
    }
    return snippets;
  };

  const snippets = extractCodeSnippets(result);

  const handleCopyAll = () => {
    navigator.clipboard.writeText(result);
    setCopiedAll(true);
    addToast('Full coding solution copied to clipboard!', 'success');
    setTimeout(() => setCopiedAll(false), 2000);
  };

  const handleCopySnippet = (code: string, idx: number) => {
    navigator.clipboard.writeText(code);
    setCopiedSnippetIdx(idx);
    addToast('Code snippet copied to clipboard!', 'success');
    setTimeout(() => setCopiedSnippetIdx(null), 2000);
  };

  const handleDownloadCode = (code: string, lang: string) => {
    const extMap: Record<string, string> = {
      typescript: 'ts',
      ts: 'ts',
      javascript: 'js',
      js: 'js',
      python: 'py',
      py: 'py',
      java: 'java',
      cpp: 'cpp',
      c: 'c',
      go: 'go',
      rust: 'rs',
      sql: 'sql',
      json: 'json',
      html: 'html',
      css: 'css'
    };
    const ext = extMap[lang.toLowerCase()] || 'ts';
    const cleanSlug = query
      .slice(0, 30)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'solution';

    const blob = new Blob([code], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${cleanSlug}.${ext}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast(`Downloaded ${cleanSlug}.${ext} successfully!`, 'success');
  };

  // Helper to colorize code lines cleanly
  const renderHighlightedCode = (rawCode: string) => {
    const lines = rawCode.split('\n');
    return lines.map((line, lIdx) => {
      // Basic token highlighting
      let formattedLine: React.ReactNode = line;
      
      const isComment = line.trim().startsWith('//') || line.trim().startsWith('#') || line.trim().startsWith('/*');
      if (isComment) {
        formattedLine = <span className="text-slate-400 italic">{line}</span>;
      }

      return (
        <div key={lIdx} className="table-row font-mono text-[13px] leading-6 hover:bg-[#0D2420] transition-colors">
          <span className="table-cell select-none pr-4 text-right text-[#8FB3AA] font-mono text-xs w-8 opacity-60">
            {lIdx + 1}
          </span>
          <span className="table-cell whitespace-pre text-[#DFF6F0] pr-4">
            {formattedLine}
          </span>
        </div>
      );
    });
  };

  // Parse result into markdown blocks
  const renderBlocks = () => {
    // If no fenced code block was found, render whole content in code box + explanation
    if (snippets.length === 0) {
      return (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#12332D] bg-black overflow-hidden shadow-xl">
            <div className="px-4 py-2.5 bg-[#061210] border-b border-[#12332D] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80 inline-block" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80 inline-block" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80 inline-block" />
                </div>
                <span className="font-mono text-[#DFF6F0] font-semibold ml-2">code-solution.ts</span>
              </div>
              <button
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0A1B18] border border-[#12332D] text-[#DFF6F0] hover:bg-[#0D2420] text-xs transition-colors"
              >
                {copiedAll ? <Check className="w-3.5 h-3.5 text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedAll ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
            <div className="p-4 overflow-x-auto max-h-[600px] overflow-y-auto">
              <div className="table w-full">
                {renderHighlightedCode(result)}
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Split text by fenced code blocks
    const parts = result.split(/```[a-zA-Z0-9_-]*\n[\s\S]*?```/g);
    let snippetPointer = 0;

    return parts.map((part, pIdx) => {
      const cleanPart = part.trim();
      const currentSnippet = snippetPointer < snippets.length ? snippets[snippetPointer] : null;

      const paragraphs = cleanPart.split('\n\n').filter(p => p.trim());

      return (
        <React.Fragment key={pIdx}>
          {cleanPart && (
            <div className="space-y-3">
              {paragraphs.map((p, paraIdx) => {
                const trimmed = p.trim();
                
                // Headings
                if (trimmed.startsWith('# ')) {
                  return (
                    <h1 key={paraIdx} className="text-xl md:text-2xl font-bold text-[#072621] dark:text-[#DFF6F0] flex items-center gap-2.5 tracking-tight">
                      <Sparkles className="w-5 h-5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                      <span>{trimmed.replace(/^#\s+/, '')}</span>
                    </h1>
                  );
                }
                if (trimmed.startsWith('## ')) {
                  return (
                    <h2 key={paraIdx} className="text-base md:text-lg font-bold text-[#072621] dark:text-[#DFF6F0] pt-3 flex items-center gap-2 border-b border-[#BEEAE0] dark:border-[#12332D] pb-2">
                      <Code2 className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
                      <span>{trimmed.replace(/^##\s+/, '')}</span>
                    </h2>
                  );
                }
                if (trimmed.startsWith('### ')) {
                  return (
                    <h3 key={paraIdx} className="text-sm font-semibold text-[#0D3B33] dark:text-[#DFF6F0] pt-1">
                      {trimmed.replace(/^###\s+/, '')}
                    </h3>
                  );
                }

                // Bullets
                if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed.match(/^\d+\.\s/)) {
                  const items = trimmed.split('\n').filter(i => i.trim());
                  return (
                    <ul key={paraIdx} className="space-y-1.5 my-2 pl-2">
                      {items.map((it, itIdx) => {
                        const clean = it.replace(/^[-*]\s+|\d+\.\s+/, '');
                        const isComplexity = clean.toLowerCase().includes('time complexity') || clean.toLowerCase().includes('space complexity');
                        return (
                          <li key={itIdx} className="flex items-start gap-2.5 text-xs md:text-sm text-[#2E5E55] dark:text-[#8FB3AA] leading-relaxed">
                            <span className={`w-1.5 h-1.5 rounded-full mt-2 shrink-0 ${isComplexity ? 'bg-[#6DD5C4] ring-2 ring-[#6DD5C4]/25' : 'bg-[#2B8A7A] dark:bg-[#6DD5C4]'}`} />
                            <div>
                              {clean.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((chunk, cIdx) => {
                                if (chunk.startsWith('**') && chunk.endsWith('**')) {
                                  return <strong key={cIdx} className="font-semibold text-[#072621] dark:text-[#DFF6F0]">{chunk.slice(2, -2)}</strong>;
                                }
                                if (chunk.startsWith('`') && chunk.endsWith('`')) {
                                  return (
                                    <code key={cIdx} className="px-1.5 py-0.5 mx-0.5 rounded bg-[#DFF6F0] dark:bg-[#0D2420] text-[#14594E] dark:text-[#6DD5C4] font-mono text-xs font-semibold">
                                      {chunk.slice(1, -1)}
                                    </code>
                                  );
                                }
                                return chunk;
                              })}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  );
                }

                // Standard paragraph
                return (
                  <p key={paraIdx} className="text-xs md:text-sm leading-relaxed text-[#2E5E55] dark:text-[#8FB3AA]">
                    {trimmed.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((chunk, cIdx) => {
                      if (chunk.startsWith('**') && chunk.endsWith('**')) {
                        return <strong key={cIdx} className="font-semibold text-[#072621] dark:text-[#DFF6F0]">{chunk.slice(2, -2)}</strong>;
                      }
                      if (chunk.startsWith('`') && chunk.endsWith('`')) {
                        return (
                          <code key={cIdx} className="px-1.5 py-0.5 mx-0.5 rounded bg-[#DFF6F0] dark:bg-[#0D2420] text-[#14594E] dark:text-[#6DD5C4] font-mono text-xs font-semibold">
                            {chunk.slice(1, -1)}
                          </code>
                        );
                      }
                      return chunk;
                    })}
                  </p>
                );
              })}
            </div>
          )}

          {/* Render the code snippet that appeared between these markdown blocks */}
          {currentSnippet && (
            <div className="my-4 rounded-2xl border border-[#12332D] bg-black overflow-hidden shadow-xl">
              {/* Code Window Header */}
              <div className="px-4 py-2.5 bg-[#061210] border-b border-[#12332D] flex items-center justify-between text-xs flex-wrap gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80 inline-block" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80 inline-block" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80 inline-block" />
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-mono text-[11px] font-bold uppercase tracking-wider">
                    {currentSnippet.lang || 'typescript'}
                  </span>
                  <span className="text-[11px] text-[#8FB3AA] hidden sm:inline-block">
                    {currentSnippet.code.split('\n').length} lines
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCopySnippet(currentSnippet.code, currentSnippet.index)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A1B18] border border-[#12332D] text-[#DFF6F0] hover:bg-[#0D2420] text-xs font-medium transition-colors"
                  >
                    {copiedSnippetIdx === currentSnippet.index ? (
                      <Check className="w-3.5 h-3.5 text-[#6DD5C4]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedSnippetIdx === currentSnippet.index ? 'Copied' : 'Copy Code'}</span>
                  </button>

                  <button
                    onClick={() => handleDownloadCode(currentSnippet.code, currentSnippet.lang)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black hover:brightness-105 text-xs font-bold transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                </div>
              </div>

              {/* Code Body with High-Contrast Typography */}
              <div className="p-4 overflow-x-auto max-h-[600px] overflow-y-auto">
                <div className="table w-full">
                  {renderHighlightedCode(currentSnippet.code)}
                </div>
              </div>
            </div>
          )}

          {(() => {
            // increment pointer after rendering code block
            snippetPointer++;
            return null;
          })()}
        </React.Fragment>
      );
    });
  };

  return (
    <div className="bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-3xl p-4 sm:p-6 md:p-8 space-y-6 shadow-sm animate-in fade-in duration-200 min-w-0 max-w-full overflow-hidden">
      {/* Top Banner Toolbar */}
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#BEEAE0] dark:border-[#12332D] flex-wrap min-w-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-2xl bg-[#DFF6F0] dark:bg-[#0A1B18] text-[#14594E] dark:text-[#6DD5C4] flex items-center justify-center shrink-0 border border-[#6DD5C4]/50 dark:border-[#12332D]">
            <Code2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-sm text-[#072621] dark:text-[#DFF6F0] break-words">
              Verified Coding Architecture & Solution
            </h3>
            <p className="text-[11px] text-[#2E5E55] dark:text-[#8FB3AA] break-words">
              High-contrast syntax display, big-O complexity analysis, and edge-case guarantees
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          <TutorVoiceBar
            sourceId={`coding-${query.slice(0, 24)}`}
            text={result}
            compact
          />
          <button
            onClick={handleCopyAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#BEEAE0] dark:border-[#12332D] bg-[#DFF6F0]/60 dark:bg-[#0A1B18] text-xs font-medium text-[#072621] dark:text-[#DFF6F0] hover:bg-[#DFF6F0] dark:hover:bg-[#0D2420] active:scale-95 transition-all shadow-sm"
          >
            {copiedAll ? <Check className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedAll ? 'Copied Solution' : 'Copy All'}</span>
          </button>

          {snippets.length > 0 && (
            <button
              onClick={() => handleDownloadCode(snippets[0].code, snippets[0].lang)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-xs font-bold hover:brightness-105 active:scale-95 transition-all shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download File</span>
            </button>
          )}
        </div>
      </div>

      {/* Render All Structured Markdown & Code Blocks */}
      <div className="space-y-4 min-w-0 max-w-full">
        {renderBlocks()}
      </div>
    </div>
  );
}
