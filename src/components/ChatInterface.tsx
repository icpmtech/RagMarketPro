import React, { useState, useEffect, useRef } from 'react';
import { 
  Send, 
  MessageSquare, 
  Cpu, 
  BookOpen, 
  ChevronDown, 
  ChevronUp, 
  Calendar, 
  Hash, 
  Plus, 
  Trash2,
  AlertCircle,
  Loader2,
  Eye,
  AudioLines,
  Volume2,
  Mic
} from 'lucide-react';
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  addDoc, 
  setDoc, 
  doc, 
  deleteDoc, 
  orderBy,
  getDocs
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ChatSession, ChatMessage } from '../types';

interface ChatInterfaceProps {
  userId: string;
  selectedDocId: string | null;
}

export default function ChatInterface({ userId, selectedDocId }: ChatInterfaceProps) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  
  // Track visual expansions of source cards
  const [expandedCitations, setExpandedCitations] = useState<{ [key: string]: boolean }>({});
  const [isSpeaking, setIsSpeaking] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && (('SpeechRecognition' in window) || ('webkitSpeechRecognition' in window))) {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = false;
      recognitionRef.current.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInputValue(transcript);
        setIsListening(false);
      };
      recognitionRef.current.onend = () => setIsListening(false);
      recognitionRef.current.onerror = () => setIsListening(false);
    }
  }, []);

  const toggleMic = () => {
    if (isListening) {
        recognitionRef.current?.stop();
    } else {
        recognitionRef.current?.start();
        setIsListening(true);
    }
  }

  const playAudioResponse = async (msgId: string, text: string) => {
    setIsSpeaking(msgId);
    try {
        const res = await fetch('/api/tts', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ text })
        });
        const data = await res.json();
        if (data.audio) {
            const audio = new Audio(`data:audio/wav;base64,${data.audio}`);
            audio.onended = () => setIsSpeaking(null);
            audio.play();
        } else {
            setIsSpeaking(null);
        }
    } catch (e) {
        console.error(e);
        setIsSpeaking(null);
    }
  }


  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load chat sessions
  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'chats'),
      where('userId', '==', userId)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const sessionList: ChatSession[] = [];
      snapshot.forEach((snap) => {
        sessionList.push(snap.data() as ChatSession);
      });
      // Sort by newest updatedAt
      sessionList.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      
      setSessions(sessionList);

      // Auto-focus the first session if none selected
      if (sessionList.length > 0 && !activeSessionId) {
        setActiveSessionId(sessionList[0].id);
      }
    }, (error) => {
      console.error("Error loading chat sessions:", error);
      handleFirestoreError(error, OperationType.LIST, 'chats');
    });

    return () => unsubscribe();
  }, [userId]);

  // Load messages for active session
  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }

    const messagesRef = collection(db, 'chats', activeSessionId, 'messages');
    const q = query(messagesRef, orderBy('createdAt', 'asc'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs: ChatMessage[] = [];
      snapshot.forEach((snap) => {
        const data = snap.data();
        msgs.push({
          id: snap.id,
          sessionId: activeSessionId,
          userId: data.userId,
          role: data.role,
          text: data.text,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : new Date().toISOString(),
          sourceChunks: data.sourceChunks || []
        });
      });
      setMessages(msgs);
    }, (error) => {
      console.error("Error loading chat logs:", error);
      handleFirestoreError(error, OperationType.LIST, `chats/${activeSessionId}/messages`);
    });

    return () => unsubscribe();
  }, [activeSessionId]);

  // Scroll to bottom on updates
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  // Create a new Chat Session
  const createNewSession = async (docIdToLink: string | null = null) => {
    const newSessionId = 'chat_' + Math.random().toString(36).substring(2, 15);
    try {
      const sessionRef = doc(db, 'chats', newSessionId);
      
      const newSession: ChatSession = {
        id: newSessionId,
        title: `Chat Session: Q&A - ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        userId,
        documentId: docIdToLink || selectedDocId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await setDoc(sessionRef, newSession);
      setActiveSessionId(newSessionId);
    } catch (err: any) {
      console.error("Error starting chat session:", err);
      handleFirestoreError(err, OperationType.CREATE, `chats/${newSessionId}`);
    }
  };

  // Delete chat session
  const handleDeleteSession = async (e: React.MouseEvent, sId: string) => {
    e.stopPropagation();
    if (!window.confirm("Do you want to delete this conversation session and logs?")) return;

    try {
      // Deleting sub-collection logs first
      let msgsSnap;
      try {
        msgsSnap = await getDocs(collection(db, 'chats', sId, 'messages'));
      } catch (err: any) {
        handleFirestoreError(err, OperationType.LIST, `chats/${sId}/messages`);
        throw err;
      }
      const dPromises: Promise<void>[] = [];
      msgsSnap.forEach((m) => {
        const path = `chats/${sId}/messages/${m.id}`;
        dPromises.push(
          deleteDoc(doc(db, 'chats', sId, 'messages', m.id)).catch(err => {
            handleFirestoreError(err, OperationType.DELETE, path);
            throw err;
          })
        );
      });
      await Promise.all(dPromises);

      // Delete main session
      try {
        await deleteDoc(doc(db, 'chats', sId));
      } catch (err: any) {
        handleFirestoreError(err, OperationType.DELETE, `chats/${sId}`);
        throw err;
      }
      if (activeSessionId === sId) {
        setActiveSessionId(null);
      }
    } catch (err: any) {
      alert("Error clearing session: " + err.message);
    }
  };

  // Send query to full stack RAG backend
  const handleQuerySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim() || isLoading) return;

    let sId = activeSessionId;
    if (!sId) {
      // Lazily create session if none active
      const newSessionId = 'chat_' + Math.random().toString(36).substring(2, 15);
      const sessionRef = doc(db, 'chats', newSessionId);
      
      const newSession: ChatSession = {
        id: newSessionId,
        title: `Dynamic Q&A - ${inputValue.trim().substring(0, 16)}...`,
        userId,
        documentId: selectedDocId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      try {
        await setDoc(sessionRef, newSession);
      } catch (err: any) {
        handleFirestoreError(err, OperationType.CREATE, `chats/${newSessionId}`);
        throw err;
      }
      sId = newSessionId;
      setActiveSessionId(newSessionId);
    }

    const currentQuery = inputValue.trim();
    setInputValue('');
    setIsLoading(true);
    setErrorText(null);

    // Optimized client optimistic rendering before backend answer
    setMessages(prev => [
      ...prev,
      {
        id: 'optimistic_user',
        sessionId: sId!,
        userId,
        role: 'user',
        text: currentQuery,
        createdAt: new Date().toISOString()
      }
    ]);

    try {
      const response = await fetch('/api/documents/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': userId
        },
        body: JSON.stringify({
          sessionId: sId,
          documentId: selectedDocId, // Pass actively filtered docId or null (all docs search)
          query: currentQuery
        })
      });

      if (!response.ok) {
        let errorMessage = 'Server error computing RAG prompt';
        try {
          const contentType = response.headers.get('content-type');
          if (contentType && contentType.includes('application/json')) {
            const errJson = await response.json();
            errorMessage = errJson.error || errorMessage;
          } else {
            const textHTML = await response.text();
            if (textHTML.includes('<pre>')) {
              const matched = textHTML.match(/<pre>([\s\S]*?)<\/pre>/);
              errorMessage = matched ? matched[1].trim() : textHTML.substring(0, 500);
            } else {
              errorMessage = textHTML.substring(0, 300) || `HTTP Error ${response.status}: ${response.statusText}`;
            }
          }
        } catch (parseErr) {
          errorMessage = `HTTP error ${response.status}: ${response.statusText || 'Unknown error'}`;
        }
        throw new Error(errorMessage);
      }

      await response.json(); // Endpoint writes messages into firestore automatically!
    } catch (err: any) {
      console.error("QA error:", err);
      setErrorText(err.message || 'Connecting to reasoning engine failed');
      // Remove optimistic message if backend errored out
      setMessages(p => p.filter(m => m.id !== 'optimistic_user'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCitationAccordionToggle = (msgId: string) => {
    setExpandedCitations(prev => ({
      ...prev,
      [msgId]: !prev[msgId]
    }));
  };

  return (
    <div className="flex h-full bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-md md:flex-row flex-col" id="chat_rag_interface">
      {/* CHAT SESSION LIST - SIDEBAR */}
      <div className="w-full md:w-64 bg-slate-50/50 border-r border-slate-200 flex flex-col shrink-0">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-white">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Conversations</span>
          <button 
            onClick={() => createNewSession(null)}
            className="p-1 px-2.5 text-xs font-bold bg-indigo-600 text-white rounded-lg flex items-center gap-1 hover:bg-indigo-700 transition-colors shadow-sm"
            title="Create chat room"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        <div className="p-2 space-y-1 overflow-y-auto flex-1 h-[140px] md:h-auto">
          {sessions.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400">
              No previous threads. Ask any question on the right to spin up a new RAG session automatically.
            </div>
          ) : (
            sessions.map((ses) => {
              const isActive = activeSessionId === ses.id;
              return (
                <div
                  key={ses.id}
                  className={`group relative flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-all ${
                    isActive 
                      ? 'bg-white text-indigo-700 hover:text-indigo-800 shadow-sm border border-slate-200/50' 
                      : 'text-slate-600 hover:bg-slate-200/40'
                  }`}
                  onClick={() => setActiveSessionId(ses.id)}
                >
                  <div className="flex items-center gap-2 truncate pr-6">
                    <MessageSquare className={`w-4 h-4 shrink-0 ${isActive ? 'text-indigo-600' : 'text-slate-400'}`} />
                    <span className="text-xs font-semibold truncate leading-tight">{ses.title}</span>
                  </div>
                  <button
                    onClick={(e) => handleDeleteSession(e, ses.id)}
                    className="absolute right-2 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-600 p-1 rounded transition-opacity"
                    title="Delete discussion thread"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* CHAT SESSION LOGS & CONTEXT INGEST */}
      <div className="flex-1 flex flex-col h-full bg-slate-900 text-slate-100 relative">
        {/* Active Context Bar Indicator */}
        <div className="p-4 border-b border-indigo-900/50 flex items-center justify-between bg-slate-800/80 backdrop-blur">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-cyan-400 animate-pulse" />
            <span className="text-xs font-bold text-cyan-100 tracking-wider">
              {selectedDocId ? (
                <>J.A.R.V.I.S. Uplink: <span className="bg-cyan-900/50 text-cyan-300 border border-cyan-800 rounded px-1.5 py-0.5 font-mono text-[10px]">Filter Selective Ingestion</span></>
              ) : (
                <>J.A.R.V.I.S. Uplink: <span className="bg-emerald-900/50 text-emerald-300 border border-emerald-800 rounded px-1.5 py-0.5 font-mono text-[10px]">Unified Corpus Semantic Search</span></>
              )}
            </span>
          </div>
          {selectedDocId && (
            <span className="text-[10px] bg-slate-700/50 border border-slate-600 px-2 py-0.5 rounded text-cyan-400/70 font-mono">Auto-filtering target</span>
          )}
        </div>

        {/* Chat log window */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center text-slate-400 select-none">
              <AudioLines className="w-12 h-12 text-cyan-600/30 mb-4 animate-pulse" />
              <h3 className="text-sm font-bold text-cyan-400 tracking-wider">J.A.R.V.I.S. Online</h3>
              <p className="text-xs mt-2 max-w-sm text-slate-500 leading-relaxed font-mono">
                Awaiting input, Sir. The systemic network is synchronized and ready for queries.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isModel = msg.role === 'model';
              return (
                <div 
                  key={msg.id}
                  className={`flex flex-col max-w-[85%] ${isModel ? 'mr-auto items-start' : 'ml-auto items-end'}`}
                >
                  <div className={`p-4 rounded-2xl ${
                    isModel 
                      ? 'bg-slate-800/80 border border-slate-700 text-slate-200 rounded-tl-none font-sans text-sm leading-relaxed shadow-[0_0_15px_rgba(34,211,238,0.1)]' 
                      : 'bg-cyan-900/40 border border-cyan-800 text-cyan-50 rounded-tr-none text-sm shadow-[0_0_15px_rgba(34,211,238,0.05)]'
                  }`}>
                    {/* Render plain lines nicely */}
                    <div className="whitespace-pre-wrap">{msg.text}</div>
                    
                    {isModel && (
                      <button 
                        onClick={() => playAudioResponse(msg.id, msg.text)}
                        className={`mt-2 flex items-center gap-1 text-[10px] ${isSpeaking === msg.id ? 'text-emerald-400' : 'text-cyan-500'} hover:text-cyan-400 font-mono font-medium`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        {isSpeaking === msg.id ? 'Speaking...' : 'Speak'}
                      </button>
                    )}
                  </div>

                  {/* CITATIONS BAR */}
                  {isModel && msg.sourceChunks && msg.sourceChunks.length > 0 && (
                    <div className="mt-1.5 w-full">
                      <button
                        onClick={() => handleCitationAccordionToggle(msg.id)}
                        className="flex items-center gap-1.5 text-[10px] text-cyan-500 font-mono font-semibold hover:text-cyan-400 focus:outline-none transition-colors"
                      >
                        <Hash className="w-3.5 h-3.5" />
                        Grounded References ({msg.sourceChunks.length})
                        {expandedCitations[msg.id] ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>

                      {expandedCitations[msg.id] && (
                        <div className="mt-2 space-y-2 max-w-lg border-l-2 border-cyan-800/50 pl-3.5 animate-slide-down">
                          {msg.sourceChunks.map((source, sIdx) => (
                            <div key={sIdx} className="bg-slate-800/50 p-2.5 rounded-xl border border-slate-700 text-[10px] leading-relaxed">
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="font-semibold text-cyan-300 truncate max-w-[70%] font-mono">
                                  📄 {source.documentName}
                                </span>
                                <span className="font-mono bg-cyan-900/50 text-cyan-400 font-semibold rounded border border-cyan-800/50 px-1.5 py-0.5 text-[9px]">
                                  {(source.similarity * 100).toFixed(1)}% match
                                </span>
                              </div>
                              <p className="text-slate-400 font-sans italic bg-slate-900 p-1.5 rounded border border-slate-800">
                                "{source.text}"
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <span className="text-[9px] text-slate-500 mt-1 px-1 font-mono">
                    {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              );
            })
          )}

          {isLoading && (
            <div className="flex flex-col items-start max-w-[85%] mr-auto">
              <div className="bg-slate-800/80 border border-slate-700 p-4 rounded-2xl rounded-tl-none flex items-center gap-3">
                <Cpu className="w-4 h-4 animate-pulse text-cyan-500 shrink-0" />
                <span className="text-xs font-mono font-medium text-cyan-400/80 animate-pulse">Processing request...</span>
              </div>
            </div>
          )}

          {errorText && (
            <div className="bg-rose-50 border border-rose-100 rounded-xl p-3 flex items-start gap-2.5 max-w-[85%] mr-auto text-rose-700">
              <AlertCircle className="w-4.5 h-4.5 shrink-0 text-rose-500 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-rose-800">Prompting failed</p>
                <p className="text-[10px] mt-0.5 leading-relaxed">{errorText}</p>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Query Input control form */}
        <form onSubmit={handleQuerySubmit} className="p-6 pt-0 bg-slate-900 border-t border-cyan-900/40 pt-5">
          <div className="relative group">
            <input
              type="text"
              required
              placeholder={
                selectedDocId 
                  ? "Query this filtered document..." 
                  : "Input instructions to J.A.R.V.I.S..."
              }
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              disabled={isLoading}
              className="w-full bg-slate-800 text-cyan-50 font-mono text-xs rounded-2xl py-4 pl-6 pr-40 border border-slate-700 outline-none focus:outline-none focus:ring-2 focus:ring-cyan-500/30 focus:border-cyan-500 transition-all shadow-inner placeholder-slate-500"
            />
            <button
               type="button"
               onClick={toggleMic}
               className={`absolute right-24 top-2 p-2 rounded-xl transition-all ${isListening ? 'text-rose-400 bg-rose-900/50' : 'text-cyan-400 hover:text-cyan-50'} `}
            >
               <Mic className="w-5 h-5" />
            </button>
            <button
              type="submit"
              disabled={isLoading || !inputValue.trim()}
              className="absolute right-2 top-2 bg-cyan-700 hover:bg-cyan-600 text-white px-5 py-2 rounded-xl text-xs font-bold transition-all shadow-[0_0_10px_rgba(34,211,238,0.2)] flex items-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer font-mono tracking-widest uppercase"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin mr-1" />
                  <span>Execute</span>
                </>
              ) : (
                <>
                  <span>Uplink</span>
                  <Send className="w-3 h-3 ml-1" />
                </>
              )}
            </button>
          </div>
          <p className="text-[10px] text-cyan-800 text-center mt-3 font-mono">System Core: <strong>J.A.R.V.I.S.</strong> • Vector Resonance Threshold: <strong>0.75</strong></p>
        </form>
      </div>
    </div>
  );
}
