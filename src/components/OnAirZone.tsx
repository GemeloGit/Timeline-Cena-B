import React, { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import { formatTime, cn } from '../lib/utils';
import { motion } from 'motion/react';
import { Radio, Monitor, Zap, PowerCircle, Timer } from 'lucide-react';
import { obsService } from '../lib/obs';

export function OnAirZone() {
  const { scheduler, programTimeline, breakTimeline, obsStatus, selectedItemId } = useStore();
  const [currentProgress, setCurrentProgress] = useState(0);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  
  const allItems = [...programTimeline, ...breakTimeline];
  const currentItem = allItems.find(i => i.id === scheduler.currentItemId);
  const selectedItem = allItems.find(i => i.id === selectedItemId);
  const nextItem = programTimeline[programTimeline.findIndex(i => i.id === scheduler.currentItemId) + 1] || null;

  // Poll for screenshots
  useEffect(() => {
    let active = true;

    const fetchScreenshot = async () => {
      if (!obsStatus.connected || !active) return;
      
      let sceneName = '';
      if (scheduler.isActive && currentItem) {
        sceneName = currentItem.sceneName;
      } else if (selectedItem) {
        sceneName = selectedItem.sceneName;
      }

      // Se não há uma cena clara e o scheduler está parado, limpa o preview (solicitação do usuário)
      if (!sceneName) {
        if (active) setScreenshot(null);
        return;
      }

      const data = await obsService.getSourceScreenshot(sceneName);
      if (active) setScreenshot(data);

    };

    const interval = setInterval(fetchScreenshot, 1000); // Poll every 1s
    fetchScreenshot();

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [obsStatus.connected, currentItem?.sceneName, selectedItem?.sceneName, scheduler.isActive]);

  // Calculate progress
  useEffect(() => {
    if (!scheduler.isActive || !scheduler.playbackStartTime || !currentItem) {
      setCurrentProgress(0);
      return;
    }

    const interval = setInterval(() => {
      const elapsed = Date.now() - (scheduler.playbackStartTime || 0);
      const progress = (elapsed / currentItem.duration) * 100;
      setCurrentProgress(Math.min(progress, 100));
    }, 100);

    return () => clearInterval(interval);
  }, [scheduler.isActive, scheduler.playbackStartTime, currentItem]);

  const remainingTime = currentItem ? Math.max(0, currentItem.duration - (scheduler.currentTime - (scheduler.playbackStartTime || scheduler.currentTime))) : 0;

  return (
    <div className="h-[380px] p-6 flex gap-6 shrink-0">
      {/* Main Screen Preview Placeholder */}
      <div className="flex-1 bg-black rounded-2xl border border-white/10 relative overflow-hidden obs-glow">
        {/* Placeholder UI for video */}
        {obsStatus.connected && screenshot ? (
          <img 
            src={screenshot} 
            className="w-full h-full object-cover" 
            alt="OBS Preview" 
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900/50">
            {obsStatus.connected ? (
              <div className="flex flex-col items-center gap-2">
                <div className="text-obs-accent text-[10px] opacity-50 font-mono uppercase tracking-[0.2em]">Previewing Scene Output</div>
                <div className="text-3xl font-light tracking-widest text-white/80 uppercase">
                  {currentItem?.sceneName || 'Scene_Main_Program'}
                </div>
              </div>
            ) : (
              <div className="text-center space-y-2">
                <PowerCircle className="w-10 h-10 text-red-500/50 mx-auto" />
                <p className="text-xs font-mono uppercase tracking-widest text-red-500/50">OBS DISCONNECTED</p>
              </div>
            )}
          </div>
        )}

        {/* Labels Overlay */}
        <div className="absolute top-4 left-4 flex items-center gap-3">
          {scheduler.isActive && (
            <div className="bg-red-600 text-[10px] font-bold px-2 py-1 rounded shadow-lg animate-pulse text-white">
              ON AIR
            </div>
          )}
        </div>

        {/* Progress Bar At Bottom */}
        <div className="absolute bottom-0 left-0 w-full h-1 bg-slate-800">
          <motion.div 
            className="h-full bg-obs-accent shadow-[0_0_10px_#6366f1]"
            animate={{ width: `${currentProgress}%` }}
            transition={{ duration: 0.1 }}
          />
        </div>
      </div>

      {/* Stats Column */}
      <div className="w-80 flex flex-col gap-4">
        <div className="bg-[#151921] p-5 rounded-2xl border border-white/10 flex-1 flex flex-col shadow-2xl">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-4 block">Status Panel</span>

          <div className="space-y-4">
            <div className="flex justify-between border-b border-white/5 pb-2">
              <span className="text-xs text-slate-400">Current</span>
              <span className="text-xs font-bold text-white truncate max-w-[150px]">
                {currentItem?.sceneName || 'IDLE'}
              </span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-2">
              <span className="text-xs text-slate-400">Ends in</span>
              <span className="text-xs font-mono font-bold text-obs-accent">
                -{formatTime(remainingTime)}
              </span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-2">
              <span className="text-xs text-slate-400">Next</span>
              <span className="text-xs font-bold text-slate-300 truncate max-w-[150px]">
                {nextItem?.sceneName || 'END OF SHOW'}
              </span>
            </div>
          </div>

          <div className="mt-auto pt-4 flex gap-2">
            <button 
              onClick={() => obsService.toggleStudioMode()}
              className="flex-1 bg-slate-800/80 border border-white/10 py-2.5 rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-slate-700 transition-all text-slate-300"
            >
              Studio Mode
            </button>
          </div>
        </div>

        {/* Break Stats */}
        <div className={cn(
          "p-5 rounded-2xl border transition-all duration-500 shadow-2xl",
          scheduler.isBreakActive ? "bg-purple-500/10 border-purple-500/20" : "bg-orange-500/10 border-orange-500/20"
        )}>
          <div className="flex items-center gap-2 mb-2">
            <div className={cn("w-2 h-2 rounded-full", scheduler.isBreakActive ? "bg-purple-500" : "bg-orange-500")} />
            <span className={cn("text-[10px] font-black uppercase tracking-widest", scheduler.isBreakActive ? "text-purple-400" : "text-orange-400")}>
              {scheduler.isBreakActive ? 'Break Active' : 'Next Break'}
            </span>
          </div>
          <div className="text-2xl font-mono text-white flex items-center gap-2">
            {scheduler.isBreakActive ? formatTime(remainingTime) : 'STANDBY'}
          </div>
          <div className="text-[10px] text-slate-500 mt-1 uppercase tracking-tight">
            Break Duration: 02:30m
          </div>
        </div>
      </div>
    </div>
  );
}
