import React, { useState, useEffect } from 'react';
import { Search, TrendingUp, TrendingDown, Clock, Activity, BarChart2, Star, Wallet, DollarSign, Briefcase } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import { doc, getDoc, setDoc, updateDoc, arrayUnion, arrayRemove, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

export default function YahooFinance({ userId }: { userId: string }) {
  const [ticker, setTicker] = useState('');
  const [data, setData] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  // User financial data
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [balance, setBalance] = useState<number>(100000);
  const [positions, setPositions] = useState<Record<string, { shares: number, avgPrice: number }>>({});
  
  // Trades
  const [tradeShares, setTradeShares] = useState(1);

  // Load / Sync profile
  useEffect(() => {
    if (!userId) return;
    const profileRef = doc(db, 'finance_profiles', userId);
    const unsub = onSnapshot(profileRef, async (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        setWatchlist(d.watchlist || []);
        setBalance(typeof d.balance === 'number' ? d.balance : 100000);
        setPositions(d.positions || {});
      } else {
        // Initialize
        try {
          await setDoc(profileRef, {
            watchlist: [],
            balance: 100000,
            positions: {}
          });
        } catch (e) {
          console.error("Failed to initialize finance profile", e);
        }
      }
    }, (err) => {
      console.error("Firestore onSnapshot error:", err);
      setError("Cannot access finance profile. Please refresh.");
    });
    return () => unsub();
  }, [userId]);

  const fetchStock = async (symbol: string) => {
    if (!symbol) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/stocks/quote/${symbol}`);
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Failed to fetch quote');
      setData(json.quote);
      
      const histResponse = await fetch(`/api/stocks/history/${symbol}`);
      const histJson = await histResponse.json();
      if (histResponse.ok && histJson.history) {
        setHistory(histJson.history);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery) return;
    setSearching(true);
    setError(null);
    try {
      const response = await fetch(`/api/stocks/search?q=${encodeURIComponent(searchQuery)}`);
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Search failed');
      setSearchResults(json.results || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSearching(false);
    }
  };

  const toggleWatchlist = async (symbol: string) => {
    if (!userId || !symbol) return;
    const profileRef = doc(db, 'finance_profiles', userId);
    try {
      if (watchlist.includes(symbol)) {
        await updateDoc(profileRef, { watchlist: arrayRemove(symbol) });
      } else {
        await updateDoc(profileRef, { watchlist: arrayUnion(symbol) });
      }
    } catch (e: any) {
      setError('Failed to update watchlist: ' + e.message);
    }
  };

  const handleTrade = async (symbol: string, price: number, type: 'buy' | 'sell') => {
    if (!userId || !symbol || tradeShares <= 0) return;
    try {
      const dbRef = doc(db, 'finance_profiles', userId);
      const snap = await getDoc(dbRef);
      if (!snap.exists()) return;
      const d = snap.data();
      let currentBal = typeof d.balance === 'number' ? d.balance : 100000;
      let pos = d.positions || {};
      
      const currentPos = pos[symbol] || { shares: 0, avgPrice: 0 };
      const cost = price * tradeShares;

      if (type === 'buy') {
        if (currentBal < cost) throw new Error('Insufficient funds');
        currentBal -= cost;
        const newShares = currentPos.shares + tradeShares;
        const newAvg = ((currentPos.shares * currentPos.avgPrice) + cost) / newShares;
        pos[symbol] = { shares: newShares, avgPrice: newAvg };
      } else if (type === 'sell') {
        if (currentPos.shares < tradeShares) throw new Error('Insufficient shares');
        currentBal += cost;
        const newShares = currentPos.shares - tradeShares;
        if (newShares === 0) {
          delete pos[symbol];
        } else {
          pos[symbol] = { shares: newShares, avgPrice: currentPos.avgPrice };
        }
      }

      await updateDoc(dbRef, { balance: currentBal, positions: pos });
      setTradeShares(1); // reset
      alert(`Successfully ${type === 'buy' ? 'bought' : 'sold'} ${tradeShares} shares of ${symbol}`);
    } catch (e: any) {
      setError('Trade failed: ' + e.message);
    }
  };

  // Calculate some dummy total if we don't have live prices for all positions, 
  // but let's just show cost basis for simplicity, or we can fetch them later.
  const calculatePortfolioValue = () => {
    // Basic cost basis representation since we don't fetch live quotes for the whole portfolio yet
    let costBasis = 0;
    Object.values(positions).forEach((p: any) => { costBasis += p.shares * p.avgPrice; });
    return { balance, costBasis, total: balance + costBasis };
  };

  const portStats = calculatePortfolioValue();

  return (
    <div className="h-full flex flex-col bg-slate-50 text-slate-800 font-sans p-4 sm:p-6 overflow-y-auto">
      <div className="flex items-center gap-3 border-b border-slate-200 pb-4 mb-6 shrink-0">
        <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center shrink-0">
          <Activity className="w-5 h-5 text-indigo-600" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800">Market Intelligence</h2>
          <p className="text-xs text-slate-500 font-medium">Real-time quotes, virtual wallet, and watchlists</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1 min-h-0">
        <div className="lg:col-span-4 flex flex-col gap-6 lg:overflow-y-auto lg:pr-2 pb-8">
          
          {/* Wallet / Portfolio Summary */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 shrink-0 bg-gradient-to-br from-indigo-600 to-indigo-800 text-white relative overflow-hidden">
            <div className="absolute -top-12 -right-12 w-32 h-32 bg-indigo-500 opacity-50 blur-3xl rounded-full"></div>
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2 text-indigo-100 relative z-10">
              <Wallet className="w-4 h-4" />
              Virtual Wallet
            </h3>
            <div className="relative z-10 space-y-4">
              <div>
                <p className="text-[10px] text-indigo-200 uppercase tracking-wider font-bold mb-0.5">Purchasing Power (Cash)</p>
                <p className="text-2xl font-bold font-mono">${portStats.balance.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
              </div>
              <div className="pt-3 border-t border-indigo-500/50 flex justify-between items-center">
                <div>
                   <p className="text-[10px] text-indigo-200 uppercase tracking-wider font-bold mb-0.5">Holdings Value (Cost)</p>
                   <p className="font-semibold font-mono">${portStats.costBasis.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
                </div>
                <div className="text-right">
                   <p className="text-[10px] text-indigo-200 uppercase tracking-wider font-bold mb-0.5">Total Assets</p>
                   <p className="font-bold font-mono">${portStats.total.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Current Positions */}
          {Object.keys(positions).length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 shrink-0">
              <h3 className="text-sm font-semibold mb-3 flex items-center gap-2 text-slate-800">
                <Briefcase className="w-4 h-4 text-emerald-500" />
                Your Positions
              </h3>
              <div className="flex flex-col gap-2 max-h-[250px] overflow-y-auto pr-1">
                {Object.entries(positions).map(([sym, pos]: [string, any]) => (
                  <div key={sym} onClick={() => fetchStock(sym)} className="flex items-center justify-between p-3 rounded-xl border border-slate-100 bg-slate-50 hover:bg-slate-100 cursor-pointer transition-colors group">
                    <div>
                      <h4 className="font-bold text-sm text-slate-800 group-hover:text-indigo-600 transition-colors">{sym}</h4>
                      <p className="text-[10px] text-slate-500 font-medium mt-0.5">{pos.shares} shares @ ${pos.avgPrice.toFixed(2)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-xs font-mono text-slate-700">${(pos.shares * pos.avgPrice).toLocaleString('en-US', {minimumFractionDigits: 2})}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Watchlist */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 shrink-0">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2 text-slate-800">
              <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
              Watchlist
            </h3>
            {watchlist.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No tickers added to watchlist yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {watchlist.map(sym => (
                  <button 
                    key={sym} 
                    onClick={() => fetchStock(sym)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-colors text-xs font-bold"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Search Form */}
          <form onSubmit={handleSearch} className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 shrink-0">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Search className="w-4 h-4 text-indigo-500" />
              Search Tickers
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="e.g. Apple, TSLA"
                className="flex-1 w-full bg-slate-50 border border-slate-200 text-sm rounded-xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all text-slate-700"
              />
              <button 
                type="submit" 
                disabled={searching}
                className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-4 py-2 font-semibold text-xs shadow-sm disabled:opacity-50 transition-colors shrink-0"
                title="Search"
              >
                {searching ? '🔍...' : 'Search'}
              </button>
            </div>
            
            {searchResults.length > 0 && (
              <div className="mt-4 flex flex-col gap-2 max-h-[200px] overflow-y-auto pr-1">
                {searchResults.map((res: any, idx) => (
                  <div key={idx} onClick={() => fetchStock(res.symbol)} className="p-3 border border-slate-100 hover:border-indigo-200 bg-slate-50 hover:bg-indigo-50/50 cursor-pointer rounded-xl transition-colors flex justify-between items-center group">
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-bold text-sm text-indigo-900 group-hover:text-indigo-700 truncate">{res.symbol}</span>
                      <span className="text-[10px] text-slate-500 truncate mt-0.5">{res.shortname || res.longname}</span>
                    </div>
                    <span className="text-[9px] bg-slate-200 text-slate-600 px-2 py-0.5 rounded uppercase font-bold shrink-0 ml-2">{res.quoteType}</span>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Direct Ticker Lookup */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 shrink-0 hidden lg:block">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-slate-500" />
              Direct Lookup
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                placeholder="AAPL"
                className="flex-1 w-full bg-slate-50 border border-slate-200 text-sm rounded-xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all font-mono uppercase text-slate-700"
              />
              <button 
                onClick={() => fetchStock(ticker)}
                disabled={loading || !ticker}
                className="bg-slate-800 hover:bg-slate-900 text-white rounded-xl px-4 py-2 font-semibold text-xs shadow-sm disabled:opacity-50 transition-colors shrink-0"
              >
                {loading ? '...' : 'Get'}
              </button>
            </div>
          </div>
          
          {error && (
            <div className="bg-rose-50 text-rose-600 border border-rose-200 p-4 rounded-xl text-xs break-words shrink-0 shadow-sm relative">
              <button onClick={() => setError(null)} className="absolute top-2 right-2 text-rose-400 hover:text-rose-600">&times;</button>
              <span className="font-bold block mb-1">Error:</span>
              {error}
            </div>
          )}
        </div>

        {/* Results Panel */}
        <div className="lg:col-span-8 flex flex-col gap-6 lg:h-full lg:min-h-0 lg:overflow-y-auto pb-8 lg:pr-2">
          {data ? (
            <>
              {/* Company Info & Actions */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-6 shrink-0">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900">{data.longName || data.shortName}</h2>
                    <span className="bg-indigo-100 text-indigo-800 px-2.5 py-0.5 rounded-lg font-mono font-bold text-sm shrink-0">{data.symbol}</span>
                  </div>
                  <p className="text-[10px] sm:text-xs text-slate-500 mt-1.5 flex flex-wrap items-center gap-2 sm:gap-3">
                    <span>{data.fullExchangeName}</span>
                    <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                    <span>{data.quoteType}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-100 rounded-xl text-[10px] sm:text-xs font-semibold text-slate-600 shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    Market {data.marketState}
                  </div>
                  <button 
                    onClick={() => toggleWatchlist(data.symbol)}
                    className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-[10px] sm:text-xs font-bold transition-all border shrink-0 ${watchlist.includes(data.symbol) ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                  >
                    <Star className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${watchlist.includes(data.symbol) ? 'fill-amber-500' : ''}`} />
                    {watchlist.includes(data.symbol) ? 'Saved' : 'Watchlist'}
                  </button>
                </div>
              </div>

              {/* Trading Banner */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 shrink-0 flex flex-col md:flex-row md:items-center justify-between gap-5 border-l-4 border-l-indigo-500">
                <div className="flex flex-wrap gap-4 sm:gap-8">
                  <div>
                     <p className="text-[9px] sm:text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1 mt-1">Trade Price</p>
                     <p className="text-xl sm:text-2xl font-bold text-slate-800 font-mono leading-none">${data.regularMarketPrice?.toFixed(2)}</p>
                  </div>
                  <div className="border-l border-slate-200 pl-4 sm:pl-8">
                     <p className="text-[9px] sm:text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1 mt-1">Your Position</p>
                     <p className="text-lg sm:text-xl font-semibold text-slate-700 font-mono leading-none">{positions[data.symbol]?.shares || 0} <span className="text-[10px] sm:text-xs text-slate-400 font-sans font-medium mb-1 inline-block">shares</span></p>
                  </div>
                </div>
                
                <div className="flex items-center gap-2 bg-slate-50 p-2 sm:p-2.5 rounded-xl border border-slate-100 w-full md:w-auto">
                  <div className="flex w-full items-center bg-white border border-slate-200 rounded-lg overflow-hidden shrink-0">
                    <span className="px-2 sm:px-3 py-2 text-[10px] sm:text-xs font-bold text-slate-500 bg-slate-50 border-r border-slate-200 select-none hidden sm:inline-block">QTY</span>
                    <input 
                      type="number" 
                      min="1" 
                      value={tradeShares} 
                      onChange={(e) => setTradeShares(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-16 sm:w-20 px-2 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-mono focus:outline-none focus:ring-0 text-center flex-1"
                    />
                  </div>
                  <button 
                    onClick={() => handleTrade(data.symbol, data.regularMarketPrice, 'buy')}
                    disabled={balance < data.regularMarketPrice * tradeShares}
                    className="px-4 w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] sm:text-xs font-bold rounded-lg disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
                  >
                    Buy
                  </button>
                  <button 
                    onClick={() => handleTrade(data.symbol, data.regularMarketPrice, 'sell')}
                    disabled={!positions[data.symbol] || positions[data.symbol].shares < tradeShares}
                    className="px-4 w-full py-2 bg-rose-600 hover:bg-rose-700 text-white text-[10px] sm:text-xs font-bold rounded-lg disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
                  >
                    Sell
                  </button>
                </div>
              </div>

              {/* Top KPI row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 shrink-0">
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
                  <p className="text-[9px] sm:text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1.5">Current Price</p>
                  <p className="text-xl sm:text-2xl font-bold text-slate-800 font-mono tracking-tight">
                    {data.currencySymbol || '$'}{data.regularMarketPrice?.toFixed(2)}
                  </p>
                  <p className={`text-[10px] sm:text-xs font-semibold flex items-center gap-1 mt-1.5 ${data.regularMarketChangePercent >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {data.regularMarketChangePercent >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                    {data.regularMarketChangePercent?.toFixed(2)}%
                  </p>
                </div>
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
                  <p className="text-[9px] sm:text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1.5">Day High</p>
                  <p className="text-lg sm:text-xl font-semibold text-slate-700 font-mono tracking-tight">{data.currencySymbol || '$'}{data.regularMarketDayHigh?.toFixed(2)}</p>
                </div>
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
                  <p className="text-[9px] sm:text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1.5">Day Low</p>
                  <p className="text-lg sm:text-xl font-semibold text-slate-700 font-mono tracking-tight">{data.currencySymbol || '$'}{data.regularMarketDayLow?.toFixed(2)}</p>
                </div>
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
                  <p className="text-[9px] sm:text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1.5">Daily Vol</p>
                  <p className="text-lg sm:text-xl font-semibold text-slate-700 font-mono tracking-tight">{(data.regularMarketVolume / 1000000).toFixed(2)}M</p>
                </div>
              </div>

              {/* Chart */}
              {history.length > 0 && (
                <div className="bg-white flex-1 rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-6 flex flex-col min-h-[350px]">
                  <h3 className="text-xs sm:text-sm font-semibold mb-6 flex items-center gap-2 shrink-0">
                    <Activity className="w-4 h-4 text-indigo-500" />
                    1-Month Price History
                  </h3>
                  <div className="flex-1 min-h-[250px] w-full relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={history} margin={{ top: 5, right: 0, left: -25, bottom: 0 }}>
                        <defs>
                          <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.25}/>
                            <stop offset="95%" stopColor="#4f46e5" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <XAxis 
                          dataKey="date" 
                          tickLine={false} 
                          axisLine={false}
                          tick={{ fontSize: 9, fill: '#64748b', fontFamily: 'monospace' }}
                          minTickGap={30}
                        />
                        <YAxis 
                          domain={['auto', 'auto']}
                          tickLine={false} 
                          axisLine={false}
                          tick={{ fontSize: 9, fill: '#64748b', fontFamily: 'monospace' }}
                          tickFormatter={(val) => `$${val}`}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (active && payload && payload.length) {
                              const d = payload[0].payload;
                              return (
                                <div className="bg-slate-900 border border-slate-800 text-white p-3 rounded-xl text-xs font-sans shadow-xl shadow-slate-900/20">
                                  <p className="font-bold text-slate-300 pb-1.5 mb-1.5 border-b border-slate-700 text-[9px] md:text-[10px] uppercase">
                                    {d.date}
                                  </p>
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[10px] md:text-[11px]">
                                    <span className="text-slate-400">Close:</span>
                                    <span className="text-right text-indigo-300 font-bold">${Number(d.close).toFixed(2)}</span>
                                    <span className="text-slate-400">Open:</span>
                                    <span className="text-right">${Number(d.open).toFixed(2)}</span>
                                    <span className="text-slate-400">High:</span>
                                    <span className="text-right text-emerald-300">${Number(d.high).toFixed(2)}</span>
                                    <span className="text-slate-400">Low:</span>
                                    <span className="text-right text-rose-300">${Number(d.low).toFixed(2)}</span>
                                  </div>
                                </div>
                              );
                            }
                            return null;
                          }}
                        />
                        <Area 
                          type="monotone" 
                          dataKey="close" 
                          stroke="#4f46e5" 
                          strokeWidth={2}
                          fillOpacity={1} 
                          fill="url(#colorPrice)" 
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 w-full border border-dashed border-slate-200 bg-white rounded-3xl flex flex-col items-center justify-center text-slate-400 items-center text-center p-6 h-[400px] shadow-sm">
              <div className="w-16 h-16 bg-slate-50 rounded-2xl flex items-center justify-center mb-4">
                 <Search className="w-8 h-8 text-slate-300" />
              </div>
              <p className="font-semibold text-slate-600 text-sm">Welcome to the Market Exchange</p>
              <p className="text-xs mt-2 text-slate-400 max-w-sm">Search for a company above, enter a ticker symbol directly, or select from your watchlist and existing positions.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
