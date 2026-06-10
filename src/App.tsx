import React, { useState, useEffect, useMemo } from 'react';
import { 
  auth,
  db,
  handleFirestoreError,
  OperationType
} from './firebase';
import { 
  signInWithPopup, 
  signOut, 
  GoogleAuthProvider, 
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import { 
  Cpu, 
  BookOpen, 
  Sparkles, 
  Database, 
  LogOut, 
  LogIn, 
  Compass, 
  Layers,
  GraduationCap,
  Menu,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip
} from 'recharts';
import DocumentManager from './components/DocumentManager';
import ChatInterface from './components/ChatInterface';
import YahooFinance from './components/YahooFinance';
import JarvisAssistant from './components/JarvisAssistant';
import { Activity, Cpu } from 'lucide-react';

const INGEST_THRESHOLD = 5;
const QUERY_THRESHOLD = 3;

const renderCustomDocDot = (props: any) => {
  const { cx, cy, payload, index } = props;
  if (payload.documents > INGEST_THRESHOLD) {
    return (
      <g key={`dot-doc-${index}`}>
        <circle 
          cx={cx} 
          cy={cy} 
          r={6} 
          fill="#4f46e5" 
          opacity={0.5} 
          className="animate-pulse" 
          style={{ transformOrigin: `${cx}px ${cy}px` }} 
        />
        <circle cx={cx} cy={cy} r={3} fill="#4f46e5" stroke="#ffffff" strokeWidth={1.5} />
      </g>
    );
  }
  return null;
};

const renderCustomQueryDot = (props: any) => {
  const { cx, cy, payload, index } = props;
  if (payload.queries > QUERY_THRESHOLD) {
    return (
      <g key={`dot-query-${index}`}>
        <circle 
          cx={cx} 
          cy={cy} 
          r={6} 
          fill="#10b981" 
          opacity={0.5} 
          className="animate-pulse" 
          style={{ transformOrigin: `${cx}px ${cy}px` }} 
        />
        <circle cx={cx} cy={cy} r={3} fill="#10b981" stroke="#ffffff" strokeWidth={1.5} />
      </g>
    );
  }
  return null;
};

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [currentView, setCurrentView] = useState<'dashboard' | 'finance' | 'jarvis'>('dashboard');

  const [activities, setActivities] = useState<{
    documents: Array<{ date: string; chunkCount: number }>;
    queries: Array<{ date: string }>;
  }>({ documents: [], queries: [] });

  // Listen to Documents and Chats
  useEffect(() => {
    if (!user) return;

    // Listen to Documents
    const docsQuery = query(
      collection(db, 'documents'),
      where('userId', '==', user.uid)
    );

    const unsubDocs = onSnapshot(docsQuery, (snapshot) => {
      const docsData: Array<{ date: string; chunkCount: number }> = [];
      snapshot.forEach((snap) => {
        const data = snap.data();
        const uploadedAt = data.uploadedAt; // ISO String
        if (uploadedAt) {
          docsData.push({
            date: uploadedAt.split('T')[0],
            chunkCount: data.chunkCount || 1,
          });
        }
      });
      setActivities((prev) => ({ ...prev, documents: docsData }));
    }, (error) => {
      console.error("docsQuery snapshot error:", error);
      handleFirestoreError(error, OperationType.LIST, 'documents');
    });

    // Listen to Chats to fetch their messages
    const chatsQuery = query(
      collection(db, 'chats'),
      where('userId', '==', user.uid)
    );

    let msgUnsubscribes: Array<() => void> = [];

    const unsubChats = onSnapshot(chatsQuery, (snapshot) => {
      // Clear old message listeners
      msgUnsubscribes.forEach((unsub) => unsub());
      msgUnsubscribes = [];

      const chatIds: string[] = [];
      snapshot.forEach((snap) => {
        chatIds.push(snap.id);
      });

      const sessionMessagesMap: { [chatId: string]: Array<{ date: string }> } = {};

      const updateQueries = () => {
        const allQueries: Array<{ date: string }> = [];
        Object.values(sessionMessagesMap).forEach((msgList) => {
          allQueries.push(...msgList);
        });
        setActivities((prev) => ({ ...prev, queries: allQueries }));
      };

      if (chatIds.length === 0) {
        setActivities((prev) => ({ ...prev, queries: [] }));
        return;
      }

      chatIds.forEach((chatId) => {
        const msgsQuery = query(
          collection(db, 'chats', chatId, 'messages'),
          where('role', '==', 'user')
        );

        const unsubMsgs = onSnapshot(msgsQuery, (msgSnapshot) => {
          const msgDates: Array<{ date: string }> = [];
          msgSnapshot.forEach((msgSnap) => {
            const mData = msgSnap.data();
            let msgDateStr = '';
            if (mData.createdAt) {
              // Check if it's firestore Timestamp or ISO
              if (mData.createdAt.toDate) {
                msgDateStr = mData.createdAt.toDate().toISOString().split('T')[0];
              } else if (typeof mData.createdAt === 'string') {
                msgDateStr = mData.createdAt.split('T')[0];
              } else if (mData.createdAt.seconds) {
                msgDateStr = new Date(mData.createdAt.seconds * 1000).toISOString().split('T')[0];
              }
            }
            if (msgDateStr) {
              msgDates.push({ date: msgDateStr });
            }
          });
          sessionMessagesMap[chatId] = msgDates;
          updateQueries();
        }, (error) => {
          console.error(`msgsQuery snapshot error for chat ${chatId}:`, error);
          handleFirestoreError(error, OperationType.LIST, `chats/${chatId}/messages`);
        });

        msgUnsubscribes.push(unsubMsgs);
      });
    }, (error) => {
      console.error("chatsQuery snapshot error:", error);
      handleFirestoreError(error, OperationType.LIST, 'chats');
    });

    return () => {
      unsubDocs();
      unsubChats();
      msgUnsubscribes.forEach((unsub) => unsub());
    };
  }, [user]);

  // Compute 30 days of data for Recharts
  const chartData = useMemo(() => {
    const today = new Date();
    
    // Create last 30 days dictionary (YYYY-MM-DD)
    const daysDict: { [key: string]: { date: string; documents: number; queries: number } } = {};
    
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(today.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      
      daysDict[dateStr] = {
        date: label,
        documents: 0,
        queries: 0,
      };
    }
    
    activities.documents.forEach((docAct) => {
      if (daysDict[docAct.date]) {
        daysDict[docAct.date].documents += docAct.chunkCount;
      }
    });
    
    activities.queries.forEach((qAct) => {
      if (daysDict[qAct.date]) {
        daysDict[qAct.date].queries += 1;
      }
    });
    
    return Object.keys(daysDict).sort().map((key) => daysDict[key]);
  }, [activities]);

  // Monitor Authentication State changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Login handler using Google Auth POPUP
  const handleGoogleSignIn = async () => {
    const provider = new GoogleAuthProvider();
    try {
      setAuthLoading(true);
      await signInWithPopup(auth, provider);
    } catch (error: any) {
      console.error("Google Authenticated login failed:", error);
      alert("Authentication error: " + error.message);
    } finally {
      setAuthLoading(false);
    }
  };

  // Sign out handler
  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setSelectedDocId(null);
    } catch (err) {
      console.error("Logout failed:", err);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center font-sans">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center"
        >
          <Cpu className="w-10 h-10 text-indigo-600 animate-spin mx-auto mb-4" />
          <p className="text-sm font-semibold text-slate-700 animate-pulse">Synchronizing secure credentials...</p>
          <p className="text-xs text-slate-400 mt-1.5 font-mono">Firebase Gateway Auth & Firestore Link</p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/50 text-slate-800 font-sans flex flex-col antialiased">
      <AnimatePresence mode="wait">
        {!user ? (
          /* ================= GORGEOUS LOGIN PORTAL ================= */
          <motion.main 
            key="login"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.4 }}
            className="flex-1 flex flex-col items-center justify-center p-6 bg-radial from-white via-indigo-50/20 to-slate-50"
            id="portal_gate"
          >
            <div className="w-full max-w-md bg-white rounded-3xl border border-slate-100 shadow-xl/5 p-8 text-center space-y-6 relative overflow-hidden">
              {/* Subtle ambient light rings inside card */}
              <div className="absolute -top-32 -left-32 w-64 h-64 bg-indigo-50 rounded-full blur-3xl opacity-60 pointer-events-none" />
              <div className="absolute -bottom-32 -right-32 w-64 h-64 bg-emerald-50 rounded-full blur-3xl opacity-60 pointer-events-none" />

              <div className="relative space-y-6">
                {/* Logo Badge */}
                <div className="inline-flex bg-indigo-50 p-3 rounded-2xl text-indigo-600 relative">
                  <Cpu className="w-8 h-8" />
                  <Sparkles className="w-4 h-4 text-emerald-500 absolute -top-1.5 -right-1.5 animate-bounce" />
                </div>

                {/* Typography Heading Pairs */}
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900 font-mono text-cyan-900">
                    J.A.R.V.I.S. Nexus Protocol
                  </h1>
                  <p className="text-xs text-slate-500 font-medium mt-1 uppercase tracking-wider">
                    Semantic Cognitive Subsystem
                  </p>
                </div>

                {/* App Description */}
                <p className="text-slate-500 text-xs leading-relaxed max-w-sm mx-auto">
                  Awaiting instructions, Sir. The system automatically partitions text chunks, computes semantic vector embeddings, and leverages <span className="text-cyan-600 font-bold">Gemini 3.5 Flash</span> for cognitive synthesis and highly grounded responses.
                </p>

                {/* Features Highlights Grid */}
                <div className="grid grid-cols-2 gap-3 text-left pt-2 pb-2">
                  <div className="p-3 bg-slate-50/75 rounded-2xl border border-slate-100/50">
                    <Database className="w-4 h-4 text-indigo-600 mb-1.5" />
                    <p className="text-xs font-bold text-slate-800">Vector Index</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">Semantic similarity grouping.</p>
                  </div>
                  <div className="p-3 bg-slate-50/75 rounded-2xl border border-slate-100/50">
                    <Compass className="w-4 h-4 text-emerald-600 mb-1.5" />
                    <p className="text-xs font-bold text-slate-800">Grounded Q&A</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">Zero hallucination answers.</p>
                  </div>
                </div>

                {/* OAuth Login Trigger Action */}
                <button
                  onClick={handleGoogleSignIn}
                  className="w-full bg-slate-950 text-white rounded-2xl py-3.5 px-4 font-semibold text-xs flex items-center justify-center gap-2.5 transition-all hover:bg-slate-900 active:scale-[0.99] shadow-md cursor-pointer"
                >
                  <LogIn className="w-4 h-4 text-slate-300" />
                  Sign in with Google Workspace
                </button>

                <div className="text-[10px] text-slate-400 font-mono flex items-center justify-center gap-1.5">
                  <span>● Zero-Trust ABAC Guarded</span>
                  <span>•</span>
                  <span>● Firestore Persistent</span>
                </div>
              </div>
            </div>
          </motion.main>
        ) : (
          /* ================= SLEEK INTERFACE WORKSPACE ================= */
          <motion.div 
            key="dashboard"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex h-screen w-screen bg-slate-50 text-slate-900 font-sans overflow-hidden relative"
          >
            {/* Mobile Sidebar Overlay (Backdrop + Slide-out Drawer Panel) */}
            <AnimatePresence>
              {isMobileSidebarOpen && (
                <>
                  {/* Backdrop Overlay */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setIsMobileSidebarOpen(false)}
                    className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-40 lg:hidden"
                  />
                  {/* Drawer Panel */}
                  <motion.aside
                    initial={{ x: '-100%' }}
                    animate={{ x: 0 }}
                    exit={{ x: '-100%' }}
                    transition={{ type: 'spring', damping: 25, stiffness: 220 }}
                    className="fixed inset-y-0 left-0 w-72 bg-white border-r border-slate-200 z-50 lg:hidden flex flex-col h-full shadow-2xl"
                  >
                    {/* Header inside mobile sidebar */}
                    <div className="p-5 flex items-center justify-between border-b border-slate-100 shrink-0">
                      <div className="flex items-center space-x-2">
                        <div className="w-8 h-8 bg-cyan-900 rounded-lg flex items-center justify-center shadow-sm">
                          <Cpu className="w-4 h-4 text-cyan-400" />
                        </div>
                        <span className="text-lg font-bold tracking-tight text-slate-800 font-mono">J.A.R.V.I.S. Hub</span>
                      </div>
                      <button
                        onClick={() => setIsMobileSidebarOpen(false)}
                        className="p-1 px-2.5 py-1.5 rounded-lg border border-slate-100 text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition-all font-semibold text-xs cursor-pointer focus:outline-none"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Navigation inside mobile sidebar */}
                    <nav className="flex-1 px-4 space-y-1 py-4 overflow-y-auto">
                      <button 
                        onClick={() => {
                          setCurrentView('dashboard');
                          setIsMobileSidebarOpen(false);
                        }} 
                        className={`w-full text-left flex items-center space-x-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all cursor-pointer ${currentView === 'dashboard' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}
                      >
                        <span className="text-base">📊</span>
                        <span>Dashboard</span>
                      </button>
                      <button 
                        onClick={() => {
                          setCurrentView('jarvis');
                          setIsMobileSidebarOpen(false);
                        }} 
                        className={`w-full text-left flex items-center space-x-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer ${currentView === 'jarvis' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}
                      >
                        <Cpu className="w-4 h-4" />
                        <span>Jarvis Assistant</span>
                      </button>
                      <button 
                        onClick={() => {
                          setCurrentView('finance');
                          setIsMobileSidebarOpen(false);
                        }} 
                        className={`w-full text-left flex items-center space-x-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all cursor-pointer ${currentView === 'finance' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}
                      >
                        <Activity className="w-4 h-4" />
                        <span>Market/Stocks</span>
                      </button>
                      <button 
                        onClick={() => { 
                          setIsMobileSidebarOpen(false); 
                          alert("Grounded using Gemini 3.5 Flash Model. Top 4 highest cosine matching embeddings are retrieved for each reasoning round."); 
                        }} 
                        className="w-full text-left flex items-center space-x-3 text-slate-500 hover:bg-slate-50 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer"
                      >
                        <span className="text-base">⚙️</span>
                        <span>Engine Settings</span>
                      </button>
                      <button 
                        onClick={() => { 
                          setIsMobileSidebarOpen(false); 
                          alert("Current endpoint keys: User-Telemetred Firebase ABAC secure query model. No custom token required."); 
                        }} 
                        className="w-full text-left flex items-center space-x-3 text-slate-500 hover:bg-slate-50 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer"
                      >
                        <span className="text-base">🔑</span>
                        <span>API Portal</span>
                      </button>

                      {/* 30-Day Activity Recharts Visualization */}
                      <div className="mt-8 pt-4 border-t border-slate-100">
                        <div className="flex items-center justify-between px-3 mb-3">
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                            <span>📊</span>
                            <span>30-Day Activity</span>
                          </p>
                          <span className="text-[9px] font-mono text-indigo-600 bg-indigo-50 font-bold px-1.5 py-0.5 rounded">
                            RAG V3.5
                          </span>
                        </div>
                        
                        <div className="h-28 w-full bg-slate-50 rounded-xl p-2 border border-slate-100">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartData} margin={{ top: 2, right: 2, left: -25, bottom: 2 }}>
                              <defs>
                                <linearGradient id="colorIngestSideMobile" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.15}/>
                                  <stop offset="95%" stopColor="#4f46e5" stopOpacity={0}/>
                                </linearGradient>
                                <linearGradient id="colorQuerySideMobile" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.15}/>
                                  <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                                </linearGradient>
                              </defs>
                              <XAxis 
                                dataKey="date" 
                                tickLine={false} 
                                axisLine={false}
                                tick={{ fontSize: 7, fill: '#94a3b8', fontFamily: 'monospace' }}
                                interval="preserveStartEnd"
                              />
                              <YAxis 
                                tickLine={false} 
                                axisLine={false}
                                tick={{ fontSize: 7, fill: '#94a3b8', fontFamily: 'monospace' }}
                                allowDecimals={false}
                              />
                              <Tooltip
                                content={({ active, payload }) => {
                                  if (active && payload && payload.length) {
                                    const docVal = payload[0].value as number;
                                    const queryVal = payload[1] ? (payload[1].value as number) : 0;
                                    return (
                                      <div className="bg-slate-900 border border-slate-800 text-white p-2.5 rounded-xl text-[9px] font-sans shadow-xl">
                                        <p className="font-semibold text-slate-300 pb-1 mb-1 border-b border-slate-800">
                                          {payload[0].payload.date}
                                        </p>
                                        <p className="text-indigo-400 font-medium flex items-center gap-1.5">
                                          <span>📂</span> Ingested: <span className="font-mono text-white">{docVal} vectors</span>
                                        </p>
                                        {payload[1] && (
                                          <p className="text-emerald-400 font-medium flex items-center gap-1.5 mt-1.5">
                                            <span>⚡</span> Queries: <span className="font-mono text-white">{queryVal} runs</span>
                                          </p>
                                        )}
                                      </div>
                                    );
                                  }
                                  return null;
                                }}
                              />
                              <Area 
                                type="monotone" 
                                dataKey="documents" 
                                stroke="#4f46e5" 
                                strokeWidth={1.5}
                                fillOpacity={1} 
                                fill="url(#colorIngestSideMobile)" 
                                name="Vector Ingest"
                                dot={renderCustomDocDot}
                                activeDot={{ r: 5 }}
                              />
                              <Area 
                                type="monotone" 
                                dataKey="queries" 
                                stroke="#10b981" 
                                strokeWidth={1.5}
                                fillOpacity={1} 
                                fill="url(#colorQuerySideMobile)" 
                                name="Queries"
                                dot={renderCustomQueryDot}
                                activeDot={{ r: 5 }}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </nav>

                    {/* Bottom stats inside mobile sidebar */}
                    <div className="p-4 border-t border-slate-100 shrink-0">
                      <div className="bg-slate-900 rounded-2xl p-4 text-white text-xs">
                        <p className="opacity-70 font-medium">Plan: Gemini 3.5 Flash LITE</p>
                        <div className="mt-2.5 h-1.5 w-full bg-slate-700 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-500 w-3/4 animate-pulse"></div>
                        </div>
                        <p className="mt-2 font-semibold">1.2k / 5k daily runs used</p>
                      </div>
                    </div>
                  </motion.aside>
                </>
              )}
            </AnimatePresence>

            {/* Sidebar Navigation */}
            <aside className="w-64 bg-white border-r border-slate-200 hidden lg:flex flex-col shrink-0 h-full">
              <div className="p-6 flex items-center space-x-2 shrink-0">
                <div className="w-8 h-8 bg-cyan-900 rounded-lg flex items-center justify-center shadow-sm">
                  <Cpu className="w-4 h-4 text-cyan-400" />
                </div>
                <span className="text-xl font-bold tracking-tight text-slate-800 font-mono">J.A.R.V.I.S. Nexus</span>
              </div>
              
              <nav className="flex-1 px-4 space-y-1 py-2 overflow-y-auto">
                <button 
                  onClick={() => setCurrentView('dashboard')}
                  className={`w-full text-left flex items-center space-x-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer ${currentView === 'dashboard' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}
                >
                  <span className="text-base">📊</span>
                  <span>Dashboard</span>
                </button>
                <button 
                  onClick={() => setCurrentView('jarvis')}
                  className={`w-full text-left flex items-center space-x-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer ${currentView === 'jarvis' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}
                >
                  <Cpu className="w-4 h-4" />
                  <span>Jarvis Assistant</span>
                </button>
                <button 
                  onClick={() => setCurrentView('finance')}
                  className={`w-full text-left flex items-center space-x-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer ${currentView === 'finance' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}
                >
                  <Activity className="w-4 h-4" />
                  <span>Market/Stocks</span>
                </button>
                <button onClick={() => alert("Grounded using Gemini 3.5 Flash Model. Top 4 highest cosine matching embeddings are retrieved for each reasoning round.")} className="w-full text-left flex items-center space-x-3 text-slate-500 hover:bg-slate-50 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer">
                  <span className="text-base">⚙️</span>
                  <span>Engine Settings</span>
                </button>
                <button onClick={() => alert("Current endpoint keys: User-Telemetred Firebase ABAC secure query model. No custom token required.")} className="w-full text-left flex items-center space-x-3 text-slate-500 hover:bg-slate-50 px-3 py-2.5 rounded-xl font-medium text-sm transition-all focus:outline-none cursor-pointer">
                  <span className="text-base">🔑</span>
                  <span>API Portal</span>
                </button>

                {/* 30-Day Activity Recharts Visualization */}
                <div className="mt-8 pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between px-3 mb-3">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                      <span>📊</span>
                      <span>30-Day Activity</span>
                    </p>
                    <span className="text-[9px] font-mono text-indigo-600 bg-indigo-50 font-bold px-1.5 py-0.5 rounded">
                      RAG V3.5
                    </span>
                  </div>
                  
                  <div className="h-28 w-full bg-slate-50 rounded-xl p-2 border border-slate-100">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 2, right: 2, left: -25, bottom: 2 }}>
                        <defs>
                          <linearGradient id="colorIngestSide" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.15}/>
                            <stop offset="95%" stopColor="#4f46e5" stopOpacity={0}/>
                          </linearGradient>
                          <linearGradient id="colorQuerySide" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.15}/>
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <XAxis 
                          dataKey="date" 
                          tickLine={false} 
                          axisLine={false}
                          tick={{ fontSize: 7, fill: '#94a3b8', fontFamily: 'monospace' }}
                          interval="preserveStartEnd"
                        />
                        <YAxis 
                          tickLine={false} 
                          axisLine={false}
                          tick={{ fontSize: 7, fill: '#94a3b8', fontFamily: 'monospace' }}
                          allowDecimals={false}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (active && payload && payload.length) {
                              const docVal = payload[0].value as number;
                              const queryVal = payload[1] ? (payload[1].value as number) : 0;
                              return (
                                <div className="bg-slate-900 border border-slate-800 text-white p-2.5 rounded-xl text-[9px] font-sans shadow-xl">
                                  <p className="font-semibold text-slate-300 pb-1 mb-1 border-b border-slate-800">
                                    {payload[0].payload.date}
                                  </p>
                                  <p className="text-indigo-400 font-medium flex items-center gap-1.5">
                                    <span>📂</span> Ingested: <span className="font-mono text-white">{docVal} vectors</span>
                                    {docVal > INGEST_THRESHOLD && (
                                      <span className="text-[7px] bg-indigo-500/30 text-indigo-300 px-1 rounded font-bold uppercase tracking-wider animate-pulse">Peak</span>
                                    )}
                                  </p>
                                  {payload[1] && (
                                    <p className="text-emerald-400 font-medium flex items-center gap-1.5 mt-1.5">
                                      <span>⚡</span> Queries: <span className="font-mono text-white">{queryVal} runs</span>
                                      {queryVal > QUERY_THRESHOLD && (
                                        <span className="text-[7px] bg-emerald-500/30 text-emerald-300 px-1 rounded font-bold uppercase tracking-wider animate-pulse font-sans">Surge</span>
                                      )}
                                    </p>
                                  )}
                                </div>
                              );
                            }
                            return null;
                          }}
                        />
                        <Area 
                          type="monotone" 
                          dataKey="documents" 
                          stroke="#4f46e5" 
                          strokeWidth={1.5}
                          fillOpacity={1} 
                          fill="url(#colorIngestSide)" 
                          name="Vector Ingest"
                          dot={renderCustomDocDot}
                          activeDot={{ r: 5 }}
                        />
                        <Area 
                          type="monotone" 
                          dataKey="queries" 
                          stroke="#10b981" 
                          strokeWidth={1.5}
                          fillOpacity={1} 
                          fill="url(#colorQuerySide)" 
                          name="Queries"
                          dot={renderCustomQueryDot}
                          activeDot={{ r: 5 }}
                        />
                      </AreaChart>
                     </ResponsiveContainer>
                   </div>
                   
                   <div className="mt-2.5 px-3 flex flex-col gap-1.5">
                     <div className="flex items-center gap-3">
                       <div className="flex items-center gap-1">
                         <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 block"></span>
                         <span className="text-[9px] font-mono text-slate-400">Vector size</span>
                       </div>
                       <div className="flex items-center gap-1">
                         <span className="w-1.5 h-1.5 rounded-full bg-[#10b981] block"></span>
                         <span className="text-[9px] font-mono text-slate-400">Queries</span>
                       </div>
                     </div>
                     <span className="text-[8.5px] text-slate-400 flex items-center gap-1 leading-normal">
                       <span className="animate-pulse text-[10px] text-indigo-500/80">●</span> 
                       Pulsing markers indicate days exceeding active thresholds (&gt;5 vectors or &gt;3 queries)
                     </span>
                   </div>
                </div>
              </nav>

              <div className="p-4 border-t border-slate-100 shrink-0">
                <div className="bg-slate-900 rounded-2xl p-4 text-white text-xs">
                  <p className="opacity-70 font-medium">Plan: Gemini 3.5 Flash LITE</p>
                  <div className="mt-2.5 h-1.5 w-full bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-indigo-500 w-3/4 animate-pulse"></div>
                  </div>
                  <p className="mt-2 font-semibold">1.2k / 5k daily runs used</p>
                </div>
              </div>
            </aside>

            {/* Main Content Area */}
            <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
              {/* Top Horizon-Responsive Navigation Bar */}
              <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 sm:px-8 shrink-0 z-30 relative shadow-xs">
                <div className="flex items-center space-x-3 sm:space-x-4">
                  {/* Hamburger Menu Toggle on Mobile/Tablet */}
                  <button
                    onClick={() => setIsMobileSidebarOpen(true)}
                    className="p-2 -ml-1 rounded-xl border border-slate-100 text-slate-600 hover:text-indigo-600 hover:bg-slate-50 transition-all lg:hidden cursor-pointer flex items-center justify-center focus:outline-none"
                    aria-label="Open Navigation Side Menu"
                  >
                    <Menu className="w-5 h-5 animate-pulse" />
                  </button>

                  {/* Brand Display (Mobile-only logo name or Desktop title) */}
                  <div className="flex items-center gap-2 lg:hidden">
                    <div className="w-8 h-8 bg-cyan-900 rounded-lg flex items-center justify-center shadow-xs">
                      <Cpu className="w-4 h-4 text-cyan-400" />
                    </div>
                    <span className="text-sm font-bold tracking-tight text-slate-900 font-mono">J.A.R.V.I.S. Uplink</span>
                  </div>

                  <div className="hidden lg:flex items-center space-x-4">
                    <h1 className="text-base font-bold text-slate-800 tracking-tight">Document Intelligence Dashboard</h1>
                    <span className="bg-emerald-100 text-emerald-700 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">System Active</span>
                  </div>
                </div>
                
                <div className="flex items-center space-x-2 sm:space-x-4">
                  <div className="text-right hidden sm:block">
                    <p className="text-sm font-semibold text-slate-800 leading-tight">{user.displayName || 'Alex Henderson'}</p>
                    <p className="text-[10px] text-slate-400 font-medium truncate max-w-[170px]">{user.email || 'Developer Account'}</p>
                  </div>
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-slate-200 rounded-full border-2 border-white shadow-sm overflow-hidden flex items-center justify-center font-bold text-slate-800 text-sm select-none">
                    {user.photoURL ? (
                      <img src={user.photoURL} alt={user.displayName || ''} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      (user.displayName || 'A').charAt(0).toUpperCase()
                    )}
                  </div>
                  <button 
                    onClick={handleSignOut}
                    className="p-2 sm:px-3 sm:py-2 rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50/50 hover:border-rose-100 transition-all flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                    title="Sign out of workspace portal"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sign Out</span>
                  </button>
                </div>
              </header>

              {/* Dashboard Content Grid */}
              <div className="flex-1 flex flex-col overflow-hidden bg-slate-50">
                {currentView === 'finance' ? (
                  <YahooFinance userId={user.uid} />
                ) : currentView === 'jarvis' ? (
                  <JarvisAssistant userId={user.uid!} />
                ) : (
                  <div className="flex-1 p-4 sm:p-6 grid grid-cols-12 gap-4 sm:gap-6 bg-slate-50 overflow-y-auto lg:overflow-hidden min-h-0">
                    {/* Left Column: File Management */}
                    <section id="document_manager_block" className="col-span-12 lg:col-span-4 flex flex-col min-h-[450px] lg:min-h-0 h-full overflow-hidden">
                      <DocumentManager 
                        userId={user.uid}
                        selectedDocId={selectedDocId}
                        onSelectDoc={setSelectedDocId}
                      />
                    </section>

                    {/* Right Column: Chat Interface */}
                    <section className="col-span-12 lg:col-span-8 flex flex-col min-h-[500px] lg:min-h-0 h-full overflow-hidden">
                      <ChatInterface 
                        userId={user.uid}
                        selectedDocId={selectedDocId}
                      />
                    </section>
                  </div>
                )}
              </div>
            </main>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
