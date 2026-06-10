import React from 'react';
import ChatInterface from './ChatInterface';
import { Cpu, Radio, Terminal, Activity, Layers, Network } from 'lucide-react';
import { motion } from 'motion/react';
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, CartesianGrid, AreaChart, Area } from 'recharts';

// Mock data for HUD
const data = Array.from({ length: 20 }, (_, i) => ({ name: i, value: Math.random() * 100 }));

export default function JarvisAssistant({ userId }: { userId: string }) {
  return (
    <div className="h-full flex flex-col bg-slate-950 text-slate-100 font-mono p-4 gap-4 overflow-hidden">
      {/* JARVIS Status Header - FUI Style */}
      <header className="flex items-center gap-6 bg-slate-950 p-4 border-b border-cyan-500/30">
        <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 20, ease: "linear" }}>
          <Cpu className="w-12 h-12 text-cyan-400" />
        </motion.div>
        <div>
          <h1 className="text-3xl font-bold text-white tracking-widest uppercase">J.A.R.V.I.S. AGI</h1>
          <p className="text-cyan-300 text-sm tracking-tight font-light">SYSTEM CONSCIOUSNESS: ACTIVE</p>
        </div>
        <div className="ml-auto flex gap-8">
          <div className="flex items-center gap-2 text-cyan-400"><Network className="w-5 h-5"/> <span className="text-xs uppercase">Link: 100%</span></div>
          <div className="flex items-center gap-2 text-cyan-400"><Layers className="w-5 h-5"/> <span className="text-xs uppercase">Core: Stable</span></div>
        </div>
      </header>
      
      {/* HUD Layout */}
      <div className="flex-1 grid grid-cols-4 gap-4">
        {/* Left HUD Panel */}
        <div className="col-span-1 flex flex-col gap-4">
            <div className="flex-1 bg-slate-900/40 border border-cyan-800/50 p-4 rounded-lg shadow-[0_0_10px_rgba(34,211,238,0.1)]">
                <h3 className="text-cyan-300 text-xs uppercase mb-4">Neural Traffic</h3>
                <ResponsiveContainer width="100%" height="80%">
                    <LineChart data={data}>
                        <Line type="monotone" dataKey="value" stroke="#22d3ee" strokeWidth={2} dot={false} />
                    </LineChart>
                </ResponsiveContainer>
            </div>
            <div className="flex-1 bg-slate-900/40 border border-cyan-800/50 p-4 rounded-lg shadow-[0_0_10px_rgba(34,211,238,0.1)]">
                <h3 className="text-cyan-300 text-xs uppercase mb-4">Core Load</h3>
                <ResponsiveContainer width="100%" height="80%">
                    <AreaChart data={data}>
                        <Area type="monotone" dataKey="value" stroke="#1e40af" fill="#1e3a8a" />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </div>

        {/* Central HUD Panel - Chat */}
        <div className="col-span-2 bg-slate-900/70 border border-cyan-500/50 rounded-lg overflow-hidden backdrop-blur-md shadow-[0_0_20px_rgba(34,211,238,0.2)]">
            <div className="h-full">
                <ChatInterface userId={userId} selectedDocId={null} />
            </div>
        </div>

        {/* Right HUD Panel */}
        <div className="col-span-1 flex flex-col gap-4">
            <div className="flex-1 bg-slate-900/40 border border-cyan-800/50 p-4 rounded-lg shadow-[0_0_10px_rgba(34,211,238,0.1)] p-6">
                <h3 className="text-cyan-300 text-xs uppercase mb-4">System Log</h3>
                <div className="text-[10px] text-slate-500 font-mono space-y-2">
                    <p className="text-cyan-500">{'>'} Neural mapping... [OK]</p>
                    <p className="text-cyan-500">{'>'} RAG Ingesting... [OK]</p>
                    <p className="text-slate-200">{'>'} Monitoring stocks...</p>
                    <p className="text-slate-200">{'>'} Awaiting command...</p>
                </div>
            </div>
        </div>
      </div>
    </div>
  );
}
