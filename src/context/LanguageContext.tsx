import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { Globe, Check, ChevronDown } from 'lucide-react';

export type Language = 'en' | 'en-IN' | 'hi';

export interface LanguageMeta {
  code: Language;
  bcp47: string;
  label: string;
  nativeName: string;
  shortCode: string;
  badgeText: string;
  aiLanguageName: string;
  subtitle: string;
}

export const LANGUAGE_META: Record<Language, LanguageMeta> = {
  en: {
    code: 'en',
    bcp47: 'en-US',
    label: 'English (US)',
    nativeName: 'English (US)',
    shortCode: 'EN',
    badgeText: 'EN',
    aiLanguageName: 'English',
    subtitle: 'US English (en-US)'
  },
  'en-IN': {
    code: 'en-IN',
    bcp47: 'en-IN',
    label: 'English (India)',
    nativeName: 'English (IN)',
    shortCode: 'EN-IN',
    badgeText: 'IN',
    aiLanguageName: 'English',
    subtitle: 'Indian English (en-IN)'
  },
  hi: {
    code: 'hi',
    bcp47: 'hi-IN',
    label: 'Hindi',
    nativeName: 'हिन्दी',
    shortCode: 'HI',
    badgeText: 'हि',
    aiLanguageName: 'Hindi (written in clear, natural Devanagari script with accurate academic terms)',
    subtitle: 'हिन्दी (hi-IN)'
  }
};

export const translations: Record<Language, Record<string, string>> = {
  en: {
    // Brand & App
    appName: 'StudyVerse AI',
    appTagline: 'AI-Powered Learning Platform',
    midnightCoder: 'Midnight Coder',

    // Header & User
    streak: 'Streak',
    day: 'Day',
    days: 'Days',
    signOut: 'Sign out',
    darkMode: 'Dark Mode',
    lightMode: 'Light Mode',
    selectLanguage: 'Language',
    english: 'English',
    hindi: 'हिन्दी (Hindi)',
    listenToTutor: 'Listen to Tutor',
    stopVoiceBtn: 'Stop Voice',
    speakingNow: 'Speaking...',

    // Navigation Items
    navDashboard: 'Dashboard',
    navStudyPack: 'Detailed Study Pack',
    navFlashcards: 'Smart Flashcards',
    navQuiz: 'Interactive Quizzes',
    navTutor: 'AI Tutor Chat & Voice',
    navMindMap: 'Interactive Mind Maps',
    navPlanner: 'Study Planner & Timer',
    navResearch: 'Research & Coding',
    navCareer: 'Career & Interview',
    navHistory: 'Learning History',
    navRooms: 'Study Rooms',
    navPptGenerator: 'AI PPT Generator',

    // Study Pack View
    studyPackHeading: 'Detailed Study Pack & Concept Synthesis',
    studyPackDesc: 'Transform notes or image OCR into deep concepts, memory tricks, common mistakes, code examples, quizzes, and 16:9 PPTX decks.',
    uploadAnyDoc: 'Upload Any Document / OCR',
    attached: 'Attached',
    docContentLabel: 'Document Content / Short Notes / OCR',
    docContentPlaceholder: "Paste notes or OCR tokens (e.g. 'React Component State Props' or 'Binary Search Tree Balancing')...",
    focusAcademic: 'Comprehensive in-depth academic synthesis',
    focusPractical: 'Advanced practical implementations & code',
    focusInterview: 'Rigorous exam & technical interview prep',
    generateStudyPackBtn: 'Generate Educational Study Pack',
    synthesizingBtn: 'Synthesizing...',
    coreStudyPackTab: 'Core Study Pack',
    mindMapTab: 'Mind Map',
    techniquesTab: 'Tricks, Patterns & Techniques',
    shortQATab: 'Short Q&A',
    askTutorTab: 'Ask AI Tutor',
    flashcardsTab: 'Flashcards',
    quizTab: 'Quiz',
    exportPptBtn: 'Export 16:9 PPTX Deck',
    exportingPptBtn: 'Compiling 16:9 Deck...',
    recommendedVideosTitle: 'Recommended Educational Videos (YouTube)',
    findingVideos: 'Finding top academic video lectures...',
    viewAll: 'View all',
    watchVideo: 'Watch Video',

    // AI Tutor in Study Pack
    inContextTutor: 'In-Context AI Tutor',
    askDoubtsTitle: 'Ask Doubts & Clarifications about this Study Pack',
    groundedIn: 'Grounded in',
    resetChat: 'Reset Chat',
    you: 'You',
    studyVerseTutor: 'StudyVerse Tutor',
    analyzingContext: 'Analyzing study pack context & synthesizing explanation...',
    explain3SentencesPrompt: 'Explain this in 3 simple sentences',
    altCodePrompt: 'Show an alternative code example',
    hardestInterviewPrompt: 'What is the hardest interview question on this?',
    avoidPitfallsPrompt: 'How do I avoid the common pitfalls?',
    askPlaceholder: 'Ask any question about this study pack (or click mic to speak)...',
    askBtn: 'Ask',
    stopVoice: 'Stop voice input',
    startVoice: 'Start continuous voice input',
    listeningVoice: 'Listening continuously... Speak your question. Click mic icon again to stop.',

    // AI PPT Generator View
    pptHeading: 'Generate & Preview Interactive Presentations (.pptx)',
    pptDesc: 'Enter any technical, scientific, or academic topic. Preview all 8 interactive slides in real-time in your browser before exporting directly to a widescreen Microsoft PowerPoint presentation deck.',
    pptTopicLabel: 'Presentation Topic or Subject',
    pptTopicPlaceholder: 'e.g. Distributed Consensus with Raft, React 19 Server Actions, Transformers Attention Mechanism...',
    quickInspiration: 'Quick Inspiration Topics:',
    pptToneLabel: 'Presentation Tone & Audience Focus',
    customNotesHeading: 'Custom Notes & Uploaded Document (Optional)',
    uploadFileBtn: 'Upload File (PDF / Images / Notes / Code)',
    clearNotesBtn: 'Clear Notes',
    extractingFileNotes: 'Transcribing and extracting notes from your uploaded file...',
    customNotesPlaceholder: 'Have custom notes or a lecture syllabus? Paste them here or upload a file above. If left empty, StudyVerse AI will automatically research the topic and build the presentation from first principles!',
    customContentActive: 'Custom Content Active: Presentation will be grounded in your provided notes & file.',
    noCustomNotesMsg: 'No custom notes provided: AI will research online & generate complete interactive slides from scratch.',
    previewDeckBtn: 'Preview Presentation Deck',
    downloadPptBtn: 'Download Presentation (.pptx)',
    synthesizingPreview: 'Synthesizing Slide Preview...',
    interactiveDeckPreview: 'Interactive Deck Preview',
    slidesReady: '8 Slides Ready',
    useArrowKeys: 'Use arrow keys or navigation buttons to browse slides',
    downloadThisDeck: 'Download This Deck (.pptx)',
    closePreview: 'Close preview',
    slideNum: 'Slide',
    prevSlide: 'Previous slide',
    nextSlide: 'Next slide',

    // Dashboard View
    welcomeBack: 'Welcome back,',
    authViaGoogle: 'Authenticated via Google',
    dashboardHeroDesc: 'Upload documents to generate detailed multi-section summaries, 10-50 question quizzes, interactive mind maps, and un-mirrored colorful flashcards.',
    quickOverview: "Here's your learning progress and performance metrics.",
    totalStudyTime: 'Total Study Time',
    flashcardsMastered: 'Cards Mastered',
    quizzesCompleted: 'Quizzes Completed',
    retentionRate: 'Retention Rate',
    studyHoursChartTitle: 'Study Hours Progression (Last 7 Days)',
    realTimeData: 'Real-Time Data',
    coreLearningTools: 'Core Learning Tools',
    recentActivityStream: 'Recent Live Activity Stream',
    recentActivity: 'Recent Study Sessions',
    continueStudying: 'Continue Studying',
    noActivityYet: 'No activity recorded yet. Start by generating a Study Pack or taking a Quiz!',

    // Common Actions
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    edit: 'Edit',
    copy: 'Copy',
    copied: 'Copied',
    close: 'Close',
    back: 'Back',
    submit: 'Submit',
    next: 'Next',
    previous: 'Previous',
    search: 'Search',
    loading: 'Loading...',
  },

  'en-IN': {},

  hi: {
    // Brand & App
    appName: 'StudyVerse AI',
    appTagline: 'एआई-संचालित शिक्षण मंच',
    midnightCoder: 'मिडनाइट कोडर',

    // Header & User
    streak: 'स्ट्रीक',
    day: 'दिन',
    days: 'दिन',
    signOut: 'साइन आउट',
    darkMode: 'डार्क मोड',
    lightMode: 'लाइट मोड',
    selectLanguage: 'भाषा',
    english: 'English (अंग्रेज़ी)',
    hindi: 'हिन्दी',
    listenToTutor: 'ट्यूटर से सुनें',
    stopVoiceBtn: 'आवाज़ रोकें',
    speakingNow: 'बोल रहे हैं...',

    // Navigation Items
    navDashboard: 'डैशबोर्ड',
    navStudyPack: 'विस्तृत स्टडी पैक',
    navFlashcards: 'स्मार्ट फ़्लैशकार्ड्स',
    navQuiz: 'इंटरैक्टिव क्विज़',
    navTutor: 'एआई ट्यूटर चैट और वॉइस',
    navMindMap: 'इंटरैक्टिव माइंड मैप्स',
    navPlanner: 'स्टडी प्लानर और टाइमर',
    navResearch: 'रिसर्च और कोडिंग',
    navCareer: 'करियर और इंटरव्यू',
    navHistory: 'लर्निंग हिस्ट्री',
    navRooms: 'स्टडी रूम्स',
    navPptGenerator: 'एआई पीपीटी जनरेटर',

    // Study Pack View
    studyPackHeading: 'विस्तृत स्टडी पैक और अवधारणा संश्लेषण',
    studyPackDesc: 'नोट्स या इमेज ओसीआर को गहन अवधारणाओं, मेमोरी ट्रिक्स, सामान्य गलतियों, कोड उदाहरणों, क्विज़ और 16:9 पीपीटी डेक में बदलें।',
    uploadAnyDoc: 'दस्तावेज़ या ओसीआर अपलोड करें',
    attached: 'संलग्न',
    docContentLabel: 'दस्तावेज़ सामग्री / संक्षिप्त नोट्स / ओसीआर',
    docContentPlaceholder: "नोट्स या ओसीआर टोकन यहाँ पेस्ट करें (जैसे 'React Component State Props' या 'Binary Search Tree')...",
    focusAcademic: 'गहन शैक्षणिक विश्लेषण व अवधारणाएँ',
    focusPractical: 'व्यावहारिक कोड व कार्यान्वयन',
    focusInterview: 'कठिन परीक्षा व तकनीकी इंटरव्यू तैयारी',
    generateStudyPackBtn: 'स्टडी पैक तैयार करें',
    synthesizingBtn: 'तैयार किया जा रहा है...',
    coreStudyPackTab: 'मुख्य स्टडी पैक',
    mindMapTab: 'माइंड मैप',
    techniquesTab: 'ट्रिक्स, पैटर्न व तकनीकें',
    shortQATab: 'संक्षिप्त प्रश्नोत्तर',
    askTutorTab: 'एआई ट्यूटर से पूछें',
    flashcardsTab: 'फ़्लैशकार्ड्स',
    quizTab: 'क्विज़',
    exportPptBtn: '16:9 पीपीटी डेक निर्यात करें',
    exportingPptBtn: 'पीपीटी संकलित हो रहा है...',
    recommendedVideosTitle: 'अनुशंसित शैक्षणिक वीडियो (YouTube)',
    findingVideos: 'शीर्ष शैक्षणिक वीडियो व्याख्यान खोजे जा रहे हैं...',
    viewAll: 'सभी देखें',
    watchVideo: 'वीडियो देखें',

    // AI Tutor in Study Pack
    inContextTutor: 'इन-कॉन्टेक्स्ट एआई ट्यूटर',
    askDoubtsTitle: 'इस स्टडी पैक के बारे में कोई भी संदेह या प्रश्न पूछें',
    groundedIn: 'आधारित विषय',
    resetChat: 'चैट रीसेट करें',
    you: 'आप',
    studyVerseTutor: 'स्टडीवर्स ट्यूटर',
    analyzingContext: 'स्टडी पैक सामग्री का विश्लेषण कर उत्तर तैयार किया जा रहा है...',
    explain3SentencesPrompt: 'इसे 3 सरल वाक्यों में समझाइए',
    altCodePrompt: 'एक वैकल्पिक कोड उदाहरण दिखाइए',
    hardestInterviewPrompt: 'इस विषय पर सबसे कठिन इंटरव्यू प्रश्न क्या है?',
    avoidPitfallsPrompt: 'सामान्य गलतियों और बग्स से कैसे बचें?',
    askPlaceholder: 'इस स्टडी पैक के बारे में कोई भी प्रश्न पूछें (या बोलने के लिए माइक दबाएँ)...',
    askBtn: 'पूछें',
    stopVoice: 'वॉइस इनपुट रोकें',
    startVoice: 'निरंतर वॉइस इनपुट प्रारंभ करें',
    listeningVoice: 'सुन रहे हैं... अपना प्रश्न बोलें। रोकने के लिए माइक पर पुनः क्लिक करें।',

    // AI PPT Generator View
    pptHeading: 'इंटरैक्टिव प्रेजेंटेशन (.pptx) बनाएं और देखें',
    pptDesc: 'कोई भी तकनीकी, वैज्ञानिक या शैक्षणिक विषय दर्ज करें। माइक्रोसॉफ्ट पावरपॉइंट डेक में निर्यात करने से पहले ब्राउज़र में वास्तविक समय में सभी 8 इंटरैक्टिव स्लाइड देखें।',
    pptTopicLabel: 'प्रेजेंटेशन विषय या शीर्षक',
    pptTopicPlaceholder: 'उदा. Raft द्वारा डिस्ट्रिब्यूटेड सर्वसम्मति, React 19 सर्वर एक्शन, ट्रांसफॉर्मर अटेंशन मैकेनिज़्म...',
    quickInspiration: 'त्वरित प्रेरणा विषय:',
    pptToneLabel: 'प्रेजेंटेशन टोन और दर्शक फोकस',
    customNotesHeading: 'कस्टम नोट्स और अपलोड किया गया दस्तावेज़ (वैकल्पिक)',
    uploadFileBtn: 'फ़ाइल अपलोड करें (PDF / इमेज / नोट्स / कोड)',
    clearNotesBtn: 'नोट्स हटाएं',
    extractingFileNotes: 'आपकी अपलोड की गई फ़ाइल से नोट्स निकाले जा रहे हैं...',
    customNotesPlaceholder: 'क्या आपके पास कस्टम नोट्स या व्याख्यान सामग्री है? उन्हें यहाँ पेस्ट करें या ऊपर फ़ाइल अपलोड करें। यदि खाली छोड़ दिया जाए, तो स्टडीवर्स एआई स्वचालित रूप से विषय पर शोध करके पूरी प्रेजेंटेशन बनाएगा!',
    customContentActive: 'कस्टम सामग्री सक्रिय: प्रेजेंटेशन आपके दिए गए नोट्स और फ़ाइल पर आधारित होगी।',
    noCustomNotesMsg: 'कोई कस्टम नोट्स नहीं: एआई ऑनलाइन रिसर्च करके शुरुआत से पूरी स्लाइड तैयार करेगा।',
    previewDeckBtn: 'प्रेजेंटेशन डेक का पूर्वावलोकन देखें',
    downloadPptBtn: 'प्रेजेंटेशन (.pptx) डाउनलोड करें',
    synthesizingPreview: 'स्लाइड पूर्वावलोकन तैयार हो रहा है...',
    interactiveDeckPreview: 'इंटरैक्टिव डेक पूर्वावलोकन',
    slidesReady: '8 स्लाइड तैयार',
    useArrowKeys: 'स्लाइड देखने के लिए एरो कीज़ या बटन का उपयोग करें',
    downloadThisDeck: 'यह डेक डाउनलोड करें (.pptx)',
    closePreview: 'पूर्वावलोकन बंद करें',
    slideNum: 'स्लाइड',
    prevSlide: 'पिछली स्लाइड',
    nextSlide: 'अगली स्लाइड',

    // Dashboard View
    welcomeBack: 'वापसी पर स्वागत है,',
    authViaGoogle: 'Google द्वारा प्रमाणित',
    dashboardHeroDesc: 'विस्तृत सारांश, 10-50 प्रश्नों की क्विज़, इंटरैक्टिव माइंड मैप और फ़्लैशकार्ड तैयार करने के लिए दस्तावेज़ अपलोड करें।',
    quickOverview: 'यह आपकी अध्ययन प्रगति और प्रदर्शन का विवरण है।',
    totalStudyTime: 'कुल अध्ययन समय',
    flashcardsMastered: 'सफल फ़्लैशकार्ड्स',
    quizzesCompleted: 'पूर्ण की गई क्विज़',
    retentionRate: 'अवधारणा प्रतिधारण दर',
    studyHoursChartTitle: 'अध्ययन घंटों की प्रगति (पिछले 7 दिन)',
    realTimeData: 'रीयल-टाइम डेटा',
    coreLearningTools: 'मुख्य शिक्षण उपकरण',
    recentActivityStream: 'हाल की अध्ययन गतिविधियाँ',
    recentActivity: 'हाल के अध्ययन सत्र',
    continueStudying: 'अध्ययन जारी रखें',
    noActivityYet: 'अभी कोई गतिविधि दर्ज नहीं है। स्टडी पैक बनाकर या क्विज़ देकर शुरुआत करें!',

    // Common Actions
    save: 'सहेजें',
    cancel: 'रद्द करें',
    delete: 'हटाएं',
    edit: 'संपादित करें',
    copy: 'कॉपी करें',
    copied: 'कॉपी हो गया',
    close: 'बंद करें',
    back: 'वापस',
    submit: 'जमा करें',
    next: 'आगे',
    previous: 'पीछे',
    search: 'खोजें',
    loading: 'लोड हो रहा है...',
  }
};

interface LanguageContextType {
  language: Language;
  bcp47: string;
  languageMeta: LanguageMeta;
  setLanguage: (lang: Language) => void;
  t: (key: string, defaultText?: string) => string;
  isHindi: boolean;
}

const LanguageContext = createContext<LanguageContextType>({
  language: 'en',
  bcp47: 'en-US',
  languageMeta: LANGUAGE_META.en,
  setLanguage: () => {},
  t: (key: string, defaultText?: string) => defaultText || key,
  isHindi: false,
});

const SUPPORTED_LANGUAGES = Object.keys(LANGUAGE_META) as Language[];

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('studyverse_language') as Language | null;
      return saved && SUPPORTED_LANGUAGES.includes(saved) ? saved : 'en';
    } catch {
      return 'en';
    }
  });

  const meta = LANGUAGE_META[language] || LANGUAGE_META.en;

  const setLanguage = (lang: Language) => {
    // Immediately cancel any active TTS output when switching languages
    if (typeof window !== 'undefined') {
      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      window.dispatchEvent(new Event('studyverse:stop-tts'));
    }

    const nextLang = SUPPORTED_LANGUAGES.includes(lang) ? lang : 'en';
    const nextMeta = LANGUAGE_META[nextLang] || LANGUAGE_META.en;
    setLanguageState(nextLang);
    try {
      localStorage.setItem('studyverse_language', nextLang);
      localStorage.setItem('studyverse_bcp47', nextMeta.bcp47);
      document.documentElement.lang = nextMeta.bcp47;
    } catch {}
  };

  useEffect(() => {
    try {
      localStorage.setItem('studyverse_language', language);
      localStorage.setItem('studyverse_bcp47', meta.bcp47);
      document.documentElement.lang = meta.bcp47;
    } catch {}
  }, [language, meta.bcp47]);

  const t = (key: string, defaultText?: string): string => {
    const dict = translations[language];
    if (dict && dict[key] !== undefined) {
      return dict[key];
    }
    // Fallback to English
    if (translations.en[key] !== undefined) {
      return translations.en[key];
    }
    return defaultText || key;
  };

  return (
    <LanguageContext.Provider
      value={{
        language,
        bcp47: meta.bcp47,
        languageMeta: meta,
        setLanguage,
        t,
        isHindi: language === 'hi'
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

/**
 * Sleek, accessible Language Switcher Dropdown for the Header
 */
export function LanguageSwitcherDropdown({ className = '' }: { className?: string }) {
  const { language, languageMeta, setLanguage, t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const toggleDropdown = () => setIsOpen((prev) => !prev);

  const selectLanguage = (lang: Language) => {
    setLanguage(lang);
    setIsOpen(false);
  };

  return (
    <div ref={dropdownRef} className={`relative inline-block text-left max-w-full min-w-0 ${className}`}>
      <button
        type="button"
        onClick={toggleDropdown}
        aria-haspopup="true"
        aria-expanded={isOpen}
        title={t('selectLanguage', 'Change language')}
        className={`flex items-center gap-1.5 sm:gap-2 max-w-full min-w-0 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all duration-150 cursor-pointer active:scale-95 select-none ${
          isOpen
            ? 'bg-[#DFF6F0] border-[#6DD5C4] text-[#072621] dark:bg-[#0B231E] dark:border-[#6DD5C4] dark:text-[#DFF6F0] ring-2 ring-[#6DD5C4]/25'
            : 'bg-white dark:bg-[#061210] border-[#BEEAE0] dark:border-[#12332D] text-slate-800 dark:text-[#DFF6F0] hover:bg-[#F2FBF8] dark:hover:bg-[#0D2420] hover:border-[#6DD5C4] dark:hover:border-[#2B8A7A] shadow-sm'
        }`}
      >
        <Globe className="w-3.5 h-3.5 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
        <span className="font-medium tracking-tight truncate max-w-[100px] sm:max-w-none">
          {languageMeta.nativeName}
        </span>
        <span className="px-1.5 py-0.5 rounded-md bg-[#DFF6F0] dark:bg-[#0C211D] text-[10px] font-bold text-[#14594E] dark:text-[#6DD5C4] shrink-0">
          {languageMeta.shortCode}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 dark:text-[#8FB3AA] shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          className="absolute right-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] shadow-xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150 overflow-hidden"
        >
          <div className="px-3 py-1.5 border-b border-slate-100 dark:border-[#12332D] mb-1 flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8FB3AA] flex items-center gap-1.5 truncate">
              <Globe className="w-3 h-3 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />
              <span className="truncate">{t('selectLanguage', 'Language')}</span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black text-[10px] font-bold shrink-0">
              {languageMeta.nativeName}
            </span>
          </div>

          <div className="max-h-72 overflow-y-auto">
            {Object.values(LANGUAGE_META).map((item) => {
              const active = language === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  role="menuitem"
                  onClick={() => selectLanguage(item.code)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 text-xs text-left transition-all duration-150 cursor-pointer active:scale-95 ${
                    active
                      ? 'bg-[#DFF6F0] dark:bg-[#0C2520] text-[#072621] dark:text-[#DFF6F0] font-bold'
                      : 'text-slate-700 dark:text-[#8FB3AA] hover:bg-[#F2FBF8] dark:hover:bg-[#0D2420] dark:hover:text-[#DFF6F0] font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-md flex items-center justify-center font-bold text-[10px] shrink-0 ${
                        active
                          ? 'bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black'
                          : 'bg-[#DFF6F0] dark:bg-[#0C211D] text-[#14594E] dark:text-[#6DD5C4]'
                      }`}
                    >
                      {item.badgeText}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold leading-tight truncate">{item.nativeName}</p>
                      <p className="text-[10px] text-slate-500 dark:text-[#8FB3AA] truncate">{item.subtitle}</p>
                    </div>
                  </div>
                  {active && <Check className="w-4 h-4 text-[#2B8A7A] dark:text-[#6DD5C4] shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
