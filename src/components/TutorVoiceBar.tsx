import React from 'react';
import { Volume2, Square } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { speakAsTutor, stopTutorSpeech, useTutorVoice } from '../utils/tutorVoice';

interface TutorVoiceBarProps {
  sourceId: string;
  text?: string;
  getText?: () => string;
  listenLabel?: string;
  stopLabel?: string;
  compact?: boolean;
  className?: string;
}

export function TutorVoiceBar({
  sourceId,
  text,
  getText,
  listenLabel,
  stopLabel,
  compact = false,
  className = '',
}: TutorVoiceBarProps) {
  const { bcp47, t } = useLanguage();
  const { isSpeaking, activeSourceId } = useTutorVoice();
  const isThisActive = isSpeaking && activeSourceId === sourceId;

  const handleListenToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Clicking again while active stops speech immediately
    if (isThisActive) {
      stopTutorSpeech();
      return;
    }
    const contentToSpeak = getText ? getText() : (text || '');
    if (!contentToSpeak || !contentToSpeak.trim()) return;
    speakAsTutor(contentToSpeak, { bcp47, sourceId });
  };

  const handleStop = (e: React.MouseEvent) => {
    e.stopPropagation();
    stopTutorSpeech();
  };

  const listenText = listenLabel || t('listenToTutor', 'Listen to Tutor');
  const stopText = stopLabel || t('stopVoiceBtn', 'Stop Voice');

  return (
    <div className={`flex flex-wrap items-center gap-2 shrink-0 max-w-full ${className}`}>
      <button
        type="button"
        onClick={handleListenToggle}
        className={`${
          compact ? 'min-h-[30px] px-2.5 py-1 text-[11px]' : 'min-h-[34px] px-3 py-1.5 text-xs'
        } rounded-xl font-bold inline-flex items-center gap-1.5 transition-all duration-150 cursor-pointer active:scale-95 border shrink-0 ${
          isThisActive
            ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black border-[#6DD5C4] shadow-sm shadow-[#2B8A7A]/25'
            : 'bg-[#DFF6F0] dark:bg-[#0A1D19] text-[#0D4A3F] dark:text-[#6DD5C4] border-[#6DD5C4]/50 dark:border-[#12332D] hover:bg-[#C6EFE5] dark:hover:bg-[#0D2722]'
        }`}
        title={isThisActive ? stopText : listenText}
      >
        <Volume2 className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0 ${isThisActive ? 'animate-pulse' : ''}`} />
        <span>{isThisActive ? t('speakingNow', 'Speaking...') : listenText}</span>
      </button>

      {isSpeaking && (
        <button
          type="button"
          onClick={handleStop}
          className={`${
            compact ? 'min-h-[30px] px-2.5 py-1 text-[11px]' : 'min-h-[34px] px-3 py-1.5 text-xs'
          } rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold inline-flex items-center gap-1.5 transition-all duration-150 cursor-pointer active:scale-95 shadow-sm shadow-rose-500/25 shrink-0`}
          title={stopText}
        >
          <Square className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} fill-current shrink-0`} />
          <span>{stopText}</span>
        </button>
      )}
    </div>
  );
}
