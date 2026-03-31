/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  BookOpen, 
  Mic, 
  MicOff, 
  Upload, 
  BrainCircuit, 
  MessageSquareText, 
  ChevronRight, 
  Info, 
  CheckCircle2,
  ArrowLeft,
  Loader2,
  Sparkles,
  Download,
  FileText,
  History
} from 'lucide-react';
import { extractTextFromPdf } from './lib/pdf';
import { LiveTutor, LiveMessage } from './lib/live-api';
import Markdown from 'react-markdown';

type Mode = 'overview' | 'upload' | 'socratic' | 'feynman' | 'feedback';

export default function App() {
  const [mode, setMode] = useState<Mode>('overview');
  const [pdfText, setPdfText] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [status, setStatus] = useState<string>('Idle');
  const [isRecording, setIsRecording] = useState(false);
  const [feedback, setFeedback] = useState<string>('');
  const [isGeneratingFeedback, setIsGeneratingFeedback] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  
  const [selectedModeConfig, setSelectedModeConfig] = useState<'socratic' | 'feynman' | null>(null);
  const [socraticDepth, setSocraticDepth] = useState('profondo');
  const [socraticFocus, setSocraticFocus] = useState('argomenti principali');
  const [feynmanAspects, setFeynmanAspects] = useState('riassunto generale');
  const [feynmanAudience, setFeynmanAudience] = useState('un ragazzo di 12 anni');
  
  const liveTutorRef = useRef<LiveTutor | null>(null);
  const messagesRef = useRef<LiveMessage[]>([]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    console.log("File selected:", file.name, file.size, file.type);
    setIsUploading(true);
    setFileName(file.name);
    try {
      const text = await extractTextFromPdf(file);
      if (!text || text.trim().length === 0) {
        throw new Error("Il PDF sembra essere vuoto o non leggibile (potrebbe essere un'immagine).");
      }
      setPdfText(text);
      setMode('upload'); // Show success state
    } catch (err: any) {
      console.error("PDF Error:", err);
      alert(`Errore nel caricamento del PDF: ${err.message || "Errore sconosciuto"}`);
    } finally {
      setIsUploading(false);
    }
  };

  const startSession = (targetMode: 'socratic' | 'feynman') => {
    setMode(targetMode);
    setMessages([]);
    messagesRef.current = [];
    setIsRecording(true);
    
    const systemInstruction = targetMode === 'socratic' 
      ? `Sei un tutor socratico. Il tuo obiettivo è verificare la comprensione dell'utente riguardo al documento fornito. 
         NON spiegare tu i concetti. Fai domande mirate che portino l'utente a ragionare e a dimostrare di aver capito.
         Sii incoraggiante ma rigoroso. Se l'utente sbaglia, fagli un'altra domanda per aiutarlo a correggersi da solo.
         
         PARAMETRI DI PERSONALIZZAZIONE:
         - Profondità delle domande: ${socraticDepth}
         - Concetti su cui concentrarsi: ${socraticFocus}
         
         Adatta il tuo stile e le tue domande in base a questi parametri.`
      : `Stiamo usando la Tecnica di Feynman. REGOLE FONDAMENTALI E INVIOLABILI:
         1. TU SEI LO STUDENTE (${feynmanAudience}), L'UTENTE È IL PROFESSORE.
         2. È ASSOLUTAMENTE VIETATO che tu spieghi i concetti. Non devi MAI dare definizioni, non devi MAI completare le frasi dell'utente, non devi MAI dare la risposta corretta.
         3. Il tuo unico compito è ASCOLTARE e FARE DOMANDE.
         
         PARAMETRI DI PERSONALIZZAZIONE:
         - Aspetti del documento da spiegare: ${feynmanAspects}
         - Pubblico di destinazione (tu): ${feynmanAudience}
         
         Come comportarti:
         - Adatta il tuo linguaggio e le tue domande al pubblico di destinazione (${feynmanAudience}).
         - Se l'utente usa una parola difficile o tecnica, interrompilo e chiedi: "Scusa, cosa significa [parola]? Non la conosco."
         - Se la spiegazione è troppo astratta, chiedi: "Non ho capito bene, puoi farmi un esempio pratico che posso capire?"
         - Se l'utente dice una cosa inesatta (basandoti sul documento), non correggerlo direttamente, ma fai una domanda che metta in crisi la sua logica: "Ma se è così, allora come mai succede quest'altra cosa?"
         - Sfida continuamente la sua capacità di semplificare.`;

    const apiKey = process.env.GEMINI_API_KEY || '';
    liveTutorRef.current = new LiveTutor(apiKey, {
      onMessage: (msg) => {
        console.log("App: Received message:", msg);
        setMessages(prev => {
          if (prev.length > 0) {
            const lastMsg = prev[prev.length - 1];
            if (lastMsg.role === msg.role) {
              // Smart append to handle both incremental chunks and full utterance updates
              let newText = lastMsg.text;
              if (msg.text.startsWith(lastMsg.text)) {
                newText = msg.text;
              } else if (!lastMsg.text.endsWith(msg.text)) {
                newText = lastMsg.text + msg.text;
              }
              
              const updatedMsg = { ...lastMsg, text: newText, timestamp: msg.timestamp };
              const next = [...prev.slice(0, -1), updatedMsg];
              messagesRef.current = next;
              return next;
            }
          }
          
          const next = [...prev, msg];
          messagesRef.current = next;
          return next;
        });
      },
      onInterrupted: () => {
        console.log("App: Interaction interrupted");
      },
      onStatusChange: (s) => {
        console.log("App: Status changed to:", s);
        setStatus(s);
      }
    });

    const initialPrompt = targetMode === 'socratic'
      ? `Ecco il testo del documento da analizzare:\n${pdfText.substring(0, 5000)}\n\nInizia la sessione dicendo esattamente: 'Ciao! Ho analizzato il tuo documento. Iniziamo subito con una domanda per verificare la tua comprensione: cosa hai trovato di più interessante o complesso in questo testo?'`
      : `Ecco il testo del documento di riferimento (tu fai finta di non saperne nulla, usalo in segreto solo per valutare se la spiegazione dell'utente ha senso e per trovare punti deboli su cui fargli domande):\n${pdfText.substring(0, 5000)}\n\nInizia la sessione dicendo esattamente: 'Ciao! Sono pronto ad ascoltarti. Quale concetto del documento vuoi spiegarmi oggi? Ricorda di usare parole adatte a ${feynmanAudience}.'`;

    liveTutorRef.current.connect(systemInstruction, initialPrompt);
  };

  const toggleMicrophone = () => {
    if (liveTutorRef.current) {
      const newRecordingState = !isRecording;
      setIsRecording(newRecordingState);
      liveTutorRef.current.setMicActive(newRecordingState);
    }
  };

  const stopSession = async () => {
    if (liveTutorRef.current) {
      liveTutorRef.current.disconnect();
      liveTutorRef.current = null;
    }
    setIsRecording(false);
    generateFeedback();
  };

  const generateFeedback = async () => {
    setIsGeneratingFeedback(true);
    setMode('feedback');
    
    try {
      const conversation = messagesRef.current.map(m => `${m.role.toUpperCase()}: ${m.text}`).join('\n');
      
      if (!conversation || conversation.trim().length === 0) {
        setFeedback("Non è stata rilevata alcuna conversazione significativa per generare un feedback.");
        return;
      }

      const prompt = `Analizza questa interazione tra un tutor AI e un utente. 
      L'utente stava usando la modalità ${mode === 'socratic' ? 'Socratico' : 'Feynman'}.
      Fornisci un feedback costruttivo basato sulla qualità della comprensione o della spiegazione dell'utente.
      Identifica punti di forza e aree di miglioramento.
      
      Inoltre, assegna un punteggio da 1 a 10 alla prestazione dell'utente.
      Spiega dettagliatamente cosa l'utente avrebbe dovuto fare diversamente o in modo più approfondito per raggiungere il punteggio massimo (10/10) la volta successiva.
      
      Struttura il feedback in modo chiaro, usando markdown (titoli, elenchi puntati, grassetto).
      
      IMPORTANTE: Se la conversazione è vuota o troppo breve, dillo chiaramente e non assegnare un punteggio.
      
      INTERAZIONE DA ANALIZZARE:
      ${conversation}`;

      // Use basic generateContent for feedback
      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt
      });
      
      setFeedback(response.text || "Impossibile generare feedback.");
    } catch (err) {
      console.error("Feedback Error:", err);
      setFeedback("Errore nella generazione del feedback.");
    } finally {
      setIsGeneratingFeedback(false);
    }
  };

  const downloadTranscript = () => {
    const transcriptText = messagesRef.current.map(m => 
      `[${new Date(m.timestamp).toLocaleTimeString()}] ${m.role.toUpperCase()}: ${m.text}`
    ).join('\n\n');
    
    const blob = new Blob([transcriptText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trascrizione_${fileName.replace('.pdf', '')}_${new Date().toISOString().slice(0,10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#FDFCFB] text-[#1A1A1A] font-sans selection:bg-[#F27D26]/20">
      {/* Header */}
      <header className="border-b border-[#1A1A1A]/10 px-6 py-4 flex justify-between items-center bg-white/80 backdrop-blur-md sticky top-0 z-50">
        <div className="flex items-center gap-2 cursor-pointer" onClick={() => setMode('overview')}>
          <div className="w-8 h-8 bg-[#F27D26] rounded-lg flex items-center justify-center text-white">
            <BrainCircuit size={20} />
          </div>
          <h1 className="font-serif italic text-xl font-bold tracking-tight">Tutor Apprendimento</h1>
        </div>
        {pdfText && (
          <div className="flex items-center gap-2 text-sm text-[#1A1A1A]/60">
            <BookOpen size={16} />
            <span className="truncate max-w-[150px]">{fileName}</span>
          </div>
        )}
      </header>

      <main className="max-w-4xl mx-auto px-6 py-12">
        <AnimatePresence mode="wait">
          {mode === 'overview' && (
            <motion.div 
              key="overview"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12"
            >
              <section className="text-center space-y-4">
                <h2 className="text-5xl font-serif italic leading-tight">
                  Padroneggia qualsiasi argomento <br />
                  <span className="text-[#F27D26]">attraverso il dialogo.</span>
                </h2>
                <p className="text-[#1A1A1A]/60 text-lg max-w-2xl mx-auto">
                  Carica un documento e scegli il tuo percorso di apprendimento. 
                  Verifica la tua comprensione o impara a spiegare come un esperto.
                </p>
              </section>

              <div className="grid md:grid-cols-2 gap-8">
                <div className="p-8 border border-[#1A1A1A]/10 rounded-3xl bg-white hover:border-[#F27D26]/30 transition-colors space-y-4">
                  <div className="w-12 h-12 bg-[#F27D26]/10 text-[#F27D26] rounded-2xl flex items-center justify-center">
                    <MessageSquareText size={24} />
                  </div>
                  <h3 className="text-2xl font-serif italic">Tutor Socratico</h3>
                  <p className="text-[#1A1A1A]/60">
                    La comprensione profonda nasce dalle domande giuste. L'AI ti guiderà a scoprire i concetti da solo, verificando che tu abbia realmente interiorizzato il materiale.
                  </p>
                  <ul className="space-y-2 text-sm text-[#1A1A1A]/80">
                    <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-[#F27D26]" /> Ragionamento attivo</li>
                    <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-[#F27D26]" /> Nessuna spiegazione passiva</li>
                    <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-[#F27D26]" /> Verifica dei punti ciechi</li>
                  </ul>
                </div>

                <div className="p-8 border border-[#1A1A1A]/10 rounded-3xl bg-white hover:border-[#F27D26]/30 transition-colors space-y-4">
                  <div className="w-12 h-12 bg-[#F27D26]/10 text-[#F27D26] rounded-2xl flex items-center justify-center">
                    <Sparkles size={24} />
                  </div>
                  <h3 className="text-2xl font-serif italic">Tecnica di Feynman</h3>
                  <p className="text-[#1A1A1A]/60">
                    "Se non lo sai spiegare in modo semplice, non lo hai capito abbastanza bene." Spiega il concetto all'AI come se fosse un bambino per consolidare la tua conoscenza.
                  </p>
                  <ul className="space-y-2 text-sm text-[#1A1A1A]/80">
                    <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-[#F27D26]" /> Semplificazione estrema</li>
                    <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-[#F27D26]" /> Identificazione lacune</li>
                    <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-[#F27D26]" /> Linguaggio chiaro e diretto</li>
                  </ul>
                </div>
              </div>

              <div className="flex justify-center">
                <button 
                  onClick={() => setMode('upload')}
                  className="px-8 py-4 bg-[#1A1A1A] text-white rounded-full font-medium flex items-center gap-2 hover:bg-[#F27D26] transition-all group"
                >
                  Inizia ora
                  <ChevronRight size={20} className="group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </motion.div>
          )}

          {mode === 'upload' && (
            <motion.div 
              key="upload"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="max-w-xl mx-auto space-y-8"
            >
              <div className="text-center space-y-2">
                <h2 className="text-3xl font-serif italic">Carica il tuo materiale</h2>
                <p className="text-[#1A1A1A]/60">Supportiamo file PDF per l'analisi del contenuto.</p>
              </div>

              {!pdfText ? (
                <label className="block">
                  <div className="border-2 border-dashed border-[#1A1A1A]/10 rounded-3xl p-12 flex flex-col items-center gap-4 cursor-pointer hover:border-[#F27D26]/50 hover:bg-[#F27D26]/5 transition-all">
                    <div className="w-16 h-16 bg-[#1A1A1A]/5 rounded-full flex items-center justify-center text-[#1A1A1A]/40">
                      {isUploading ? <Loader2 className="animate-spin" size={32} /> : <Upload size={32} />}
                    </div>
                    <div className="text-center">
                      <span className="text-lg font-medium">Trascina o clicca per caricare</span>
                      <p className="text-sm text-[#1A1A1A]/40">PDF fino a 10MB</p>
                    </div>
                    <input type="file" accept=".pdf" className="hidden" onChange={handleFileUpload} disabled={isUploading} />
                  </div>
                </label>
              ) : (
                <div className="space-y-6">
                  <div className="p-6 bg-[#F27D26]/10 border border-[#F27D26]/20 rounded-2xl flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-[#F27D26] rounded-xl flex items-center justify-center text-white">
                        <BookOpen size={20} />
                      </div>
                      <div>
                        <p className="font-medium">{fileName}</p>
                        <p className="text-xs text-[#F27D26]">Documento pronto</p>
                      </div>
                    </div>
                    <button onClick={() => {setPdfText(''); setFileName('');}} className="text-sm font-medium hover:underline">Cambia</button>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <button 
                      onClick={() => setSelectedModeConfig(selectedModeConfig === 'socratic' ? null : 'socratic')}
                      className={`p-6 border rounded-2xl transition-all text-left space-y-2 group ${selectedModeConfig === 'socratic' ? 'border-[#F27D26] bg-[#F27D26]/5' : 'border-[#1A1A1A]/10 hover:border-[#F27D26] hover:bg-white'}`}
                    >
                      <h4 className="font-serif italic text-lg group-hover:text-[#F27D26]">Tutor Socratico</h4>
                      <p className="text-xs text-[#1A1A1A]/60">Verifica la tua comprensione tramite domande.</p>
                    </button>
                    <button 
                      onClick={() => setSelectedModeConfig(selectedModeConfig === 'feynman' ? null : 'feynman')}
                      className={`p-6 border rounded-2xl transition-all text-left space-y-2 group ${selectedModeConfig === 'feynman' ? 'border-[#F27D26] bg-[#F27D26]/5' : 'border-[#1A1A1A]/10 hover:border-[#F27D26] hover:bg-white'}`}
                    >
                      <h4 className="font-serif italic text-lg group-hover:text-[#F27D26]">Tecnica Feynman</h4>
                      <p className="text-xs text-[#1A1A1A]/60">Spiega il concetto in modo semplice.</p>
                    </button>
                  </div>

                  {selectedModeConfig === 'socratic' && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="p-6 border border-[#1A1A1A]/10 rounded-2xl bg-white space-y-4"
                    >
                      <h4 className="font-serif italic text-lg">Personalizza Tutor Socratico</h4>
                      <div className="space-y-4">
                        <div>
                          <label className="block text-sm font-medium mb-1">Profondità delle domande</label>
                          <select 
                            value={socraticDepth} 
                            onChange={(e) => setSocraticDepth(e.target.value)}
                            className="w-full p-2 border border-[#1A1A1A]/20 rounded-lg text-sm bg-white"
                          >
                            <option value="superficiale">Superficiale (Concetti base)</option>
                            <option value="profondo">Profondo (Analisi e ragionamento)</option>
                            <option value="filosofico">Filosofico (Implicazioni e principi primi)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-medium mb-1">Focus sui concetti</label>
                          <select 
                            value={socraticFocus} 
                            onChange={(e) => setSocraticFocus(e.target.value)}
                            className="w-full p-2 border border-[#1A1A1A]/20 rounded-lg text-sm bg-white"
                          >
                            <option value="termini chiave">Termini chiave e definizioni</option>
                            <option value="argomenti principali">Argomenti principali</option>
                            <option value="applicazioni pratiche">Applicazioni pratiche</option>
                          </select>
                        </div>
                        <button 
                          onClick={() => startSession('socratic')}
                          className="w-full py-3 bg-[#1A1A1A] text-white rounded-xl font-medium hover:bg-[#F27D26] transition-colors"
                        >
                          Avvia Sessione Socratica
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {selectedModeConfig === 'feynman' && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="p-6 border border-[#1A1A1A]/10 rounded-2xl bg-white space-y-4"
                    >
                      <h4 className="font-serif italic text-lg">Personalizza Tecnica Feynman</h4>
                      <div className="space-y-4">
                        <div>
                          <label className="block text-sm font-medium mb-1">Aspetti da spiegare</label>
                          <select 
                            value={feynmanAspects} 
                            onChange={(e) => setFeynmanAspects(e.target.value)}
                            className="w-full p-2 border border-[#1A1A1A]/20 rounded-lg text-sm bg-white"
                          >
                            <option value="riassunto generale">Riassunto generale</option>
                            <option value="sezioni specifiche">Sezioni specifiche</option>
                            <option value="dettagli tecnici">Dettagli tecnici</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-medium mb-1">Pubblico di destinazione</label>
                          <select 
                            value={feynmanAudience} 
                            onChange={(e) => setFeynmanAudience(e.target.value)}
                            className="w-full p-2 border border-[#1A1A1A]/20 rounded-lg text-sm bg-white"
                          >
                            <option value="un bambino di 5 anni">Bambino di 5 anni</option>
                            <option value="un ragazzo di 12 anni">Ragazzo di 12 anni</option>
                            <option value="uno studente universitario">Studente universitario</option>
                            <option value="un esperto">Esperto del settore</option>
                          </select>
                        </div>
                        <button 
                          onClick={() => startSession('feynman')}
                          className="w-full py-3 bg-[#1A1A1A] text-white rounded-xl font-medium hover:bg-[#F27D26] transition-colors"
                        >
                          Avvia Sessione Feynman
                        </button>
                      </div>
                    </motion.div>
                  )}
                </div>
              )}
              
              <button 
                onClick={() => setMode('overview')}
                className="flex items-center gap-2 text-sm text-[#1A1A1A]/40 hover:text-[#1A1A1A] transition-colors"
              >
                <ArrowLeft size={16} /> Torna alla panoramica
              </button>
            </motion.div>
          )}

          {(mode === 'socratic' || mode === 'feynman') && (
            <motion.div 
              key="session"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-8"
            >
              <div className="flex justify-between items-center">
                <div>
                  <h2 className="text-3xl font-serif italic">
                    {mode === 'socratic' ? 'Sessione Socratica' : 'Sessione Feynman'}
                  </h2>
                  <p className="text-[#1A1A1A]/60 flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${status === 'Connected' ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
                    {status}
                  </p>
                </div>
                <button 
                  onClick={stopSession}
                  className="px-6 py-2 bg-red-500 text-white rounded-full text-sm font-medium hover:bg-red-600 transition-colors"
                >
                  Termina Sessione
                </button>
              </div>

              <div className="h-[500px] border border-[#1A1A1A]/10 rounded-3xl bg-white overflow-hidden flex flex-col">
                <div className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-thin">
                  {messages.length === 0 && (
                    <div className="h-full flex flex-col items-center justify-center text-[#1A1A1A]/30 space-y-4">
                      <div className="w-16 h-16 border-2 border-dashed border-current rounded-full flex items-center justify-center animate-spin-slow">
                        <Mic size={32} />
                      </div>
                      <p>In attesa dell'AI...</p>
                    </div>
                  )}
                  {messages.map((msg, i) => (
                    <motion.div 
                      key={i}
                      initial={{ opacity: 0, x: msg.role === 'user' ? 20 : -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div className={`max-w-[80%] p-4 rounded-2xl ${
                        msg.role === 'user' 
                          ? 'bg-[#F27D26] text-white rounded-tr-none' 
                          : 'bg-[#1A1A1A]/5 text-[#1A1A1A] rounded-tl-none'
                      }`}>
                        <p className="text-sm leading-relaxed">{msg.text}</p>
                      </div>
                    </motion.div>
                  ))}
                </div>
                
                <div className="p-6 border-t border-[#1A1A1A]/10 bg-[#FDFCFB]/50 flex flex-col items-center justify-center gap-4">
                  <div className="flex items-center justify-center gap-8">
                    <div className="flex flex-col items-center gap-2">
                    <button 
                      onClick={toggleMicrophone}
                      className={`w-16 h-16 rounded-full flex items-center justify-center transition-all ${isRecording ? 'bg-[#F27D26] text-white scale-110 shadow-lg shadow-[#F27D26]/20 hover:bg-[#d96b1e]' : 'bg-[#1A1A1A]/5 text-[#1A1A1A]/40 hover:bg-[#1A1A1A]/10'}`}
                    >
                      {isRecording ? <Mic size={32} className="animate-pulse" /> : <MicOff size={32} />}
                    </button>
                      <span className="text-xs font-medium uppercase tracking-widest text-[#1A1A1A]/40">
                        {isRecording ? 'In ascolto' : 'Microfono spento'}
                      </span>
                    </div>
                  </div>
                  <div className="w-full flex justify-between px-4 text-[10px] text-[#1A1A1A]/30 uppercase tracking-widest font-mono">
                    <span>Messaggi: {messages.length}</span>
                    <span>Audio: {status === 'Connected' ? 'Attivo' : 'Inattivo'}</span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {mode === 'feedback' && (
            <motion.div 
              key="feedback"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-3xl mx-auto space-y-8"
            >
              <div className="text-center space-y-2">
                <h2 className="text-4xl font-serif italic">Analisi Sessione</h2>
                <p className="text-[#1A1A1A]/60">Ecco il resoconto della tua attività di apprendimento.</p>
              </div>

              <div className="flex bg-[#1A1A1A]/5 p-1 rounded-2xl w-fit mx-auto mb-8">
                <button 
                  onClick={() => setShowTranscript(false)}
                  className={`px-6 py-2 rounded-xl text-sm font-medium transition-all flex items-center gap-2 ${!showTranscript ? 'bg-white shadow-sm text-[#F27D26]' : 'text-[#1A1A1A]/60 hover:text-[#1A1A1A]'}`}
                >
                  <Sparkles size={16} />
                  Feedback AI
                </button>
                <button 
                  onClick={() => setShowTranscript(true)}
                  className={`px-6 py-2 rounded-xl text-sm font-medium transition-all flex items-center gap-2 ${showTranscript ? 'bg-white shadow-sm text-[#F27D26]' : 'text-[#1A1A1A]/60 hover:text-[#1A1A1A]'}`}
                >
                  <History size={16} />
                  Trascrizione
                </button>
              </div>

              <div className="p-8 border border-[#1A1A1A]/10 rounded-3xl bg-white shadow-sm relative overflow-hidden min-h-[400px]">
                {isGeneratingFeedback ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-white/80 backdrop-blur-sm z-10">
                    <Loader2 className="animate-spin text-[#F27D26]" size={48} />
                    <p className="text-[#1A1A1A]/60 animate-pulse font-medium">Analizzando la conversazione...</p>
                  </div>
                ) : null}

                {!showTranscript ? (
                  <motion.div 
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="prose prose-slate max-w-none"
                  >
                    <div className="markdown-body">
                      <Markdown>{feedback}</Markdown>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div 
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="space-y-6"
                  >
                    <div className="flex justify-between items-center mb-4">
                      <h3 className="font-serif italic text-xl flex items-center gap-2">
                        <FileText size={20} className="text-[#F27D26]" />
                        Trascrizione Completa
                      </h3>
                      <button 
                        onClick={downloadTranscript}
                        className="text-xs font-medium bg-[#1A1A1A] text-white px-4 py-2 rounded-full flex items-center gap-2 hover:bg-[#F27D26] transition-colors"
                      >
                        <Download size={14} />
                        Scarica TXT
                      </button>
                    </div>
                    <div className="space-y-4 max-h-[500px] overflow-y-auto pr-4 scrollbar-thin">
                      {messages.map((msg, i) => (
                        <div key={i} className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${msg.role === 'user' ? 'bg-[#F27D26]/10 text-[#F27D26]' : 'bg-[#1A1A1A]/10 text-[#1A1A1A]'}`}>
                              {msg.role === 'user' ? 'Tu' : 'AI'}
                            </span>
                            <span className="text-[10px] text-[#1A1A1A]/30">
                              {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="text-sm text-[#1A1A1A]/80 leading-relaxed pl-1 border-l-2 border-[#1A1A1A]/5">
                            {msg.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </div>

              <div className="flex justify-center gap-4">
                <button 
                  onClick={() => setMode('upload')}
                  className="px-8 py-3 border border-[#1A1A1A]/10 rounded-full font-medium hover:bg-[#1A1A1A]/5 transition-colors"
                >
                  Nuova Sessione
                </button>
                <button 
                  onClick={() => setMode('overview')}
                  className="px-8 py-3 bg-[#1A1A1A] text-white rounded-full font-medium hover:bg-[#F27D26] transition-colors"
                >
                  Torna alla Home
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer Info */}
      <footer className="max-w-4xl mx-auto px-6 py-12 border-t border-[#1A1A1A]/5 mt-12">
        <div className="flex items-start gap-4 text-[#1A1A1A]/40 text-sm">
          <Info size={20} className="shrink-0 mt-1" />
          <p>
            Questa applicazione utilizza l'intelligenza artificiale per guidare il tuo studio. 
            Il Tutor Socratico ti aiuta a costruire la conoscenza, mentre la Tecnica di Feynman 
            ti aiuta a consolidarla. Carica un PDF per iniziare.
          </p>
        </div>
      </footer>
    </div>
  );
}
