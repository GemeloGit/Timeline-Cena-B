import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, Globe, Lock, Wifi, AlertTriangle } from 'lucide-react';
import { useStore } from '../store/useStore';
import { obsService } from '../lib/obs';
import { cn } from '../lib/utils';

interface ConnectionModalProps {
  onClose: () => void;
}

export function ConnectionModal({ onClose }: ConnectionModalProps) {
  const { obsStatus, setObsStatus, setScenes } = useStore();
  const [host, setHost] = useState(obsStatus.host || 'localhost');
  const [port, setPort] = useState(obsStatus.port || '4455');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      await obsService.connect(host, port, password);
      const scenes = await obsService.getScenes();
      setScenes(scenes);
      setObsStatus({ 
        connected: true, 
        host, 
        port, 
        authenticated: !!password,
        error: null 
      });
      onClose();
    } catch (err: any) {
      let message = err?.message || 'Failed to connect to OBS. Ensure OBS is running and WebSocket is enabled.';
      
      // Specifically handle the "authentication required" error to guide the user
      if (message.includes('authentication') || message.includes('Identify')) {
        message = 'OBS requires a password. Please check "Enable Authentication" in OBS WebSocket settings and enter the password here.';
      }
      
      setError(message);
      setObsStatus({ connected: false, error: message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-md bg-[#151515] border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/5">
          <div className="flex items-center gap-2">
            <Wifi className="w-5 h-5 text-blue-400" />
            <h2 className="font-semibold text-lg">OBS Connection</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConnect} className="p-6 space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-mono uppercase tracking-widest text-gray-500">Host Address</label>
            <div className="relative">
              <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <input 
                type="text" 
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="localhost"
                className="w-full bg-black/40 border border-white/10 rounded-lg py-2.5 pl-10 pr-4 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/50 transition-all font-mono text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-mono uppercase tracking-widest text-gray-500">Port</label>
            <input 
              type="text" 
              value={port}
              onChange={(e) => setPort(e.target.value)}
              placeholder="4455"
              className="w-full bg-black/40 border border-white/10 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/50 transition-all font-mono text-sm"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-mono uppercase tracking-widest text-gray-500">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-black/40 border border-white/10 rounded-lg py-2.5 pl-10 pr-4 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/50 transition-all font-mono text-sm"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-300 leading-relaxed font-mono">{error}</p>
            </div>
          )}

          <button 
            type="submit"
            disabled={loading}
            className={cn(
              "w-full bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white font-semibold py-3 rounded-xl shadow-lg shadow-blue-900/20 transition-all transform active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed mt-2",
              loading && "animate-pulse"
            )}
          >
            {loading ? 'CONNECTING...' : 'ESTABLISH CONNECTION'}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
