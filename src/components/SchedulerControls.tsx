import React, { useEffect, useRef } from 'react';
import { useStore } from '../store/useStore';
import { obsService } from '../lib/obs';
import { Play, Square, RotateCcw, Radio, Disc, Maximize2 } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';

export function SchedulerControls() {
  const { scheduler, setScheduler, resetScheduler, startPlayout, programTimeline, breakTimeline, obsStatus } = useStore();
  const scheduleTimer = useRef<NodeJS.Timeout | null>(null);

  // Engine Logic
  useEffect(() => {
    if (!scheduler.isActive || !obsStatus.connected) {
      if (scheduleTimer.current) clearInterval(scheduleTimer.current);
      return;
    }

    const runEngine = async () => {
      const now = Date.now();

      // Find all scheduled items across both tracks
      const allItems = [...programTimeline, ...breakTimeline];
      
      // Determine what SHOULD be playing right now based on absolute timeline positions
      const currentScheduled = [...breakTimeline, ...programTimeline].find(item => {
        const start = item.startTime || 0;
        return now >= start && now < (start + item.duration);
      });

      // --- LOGIC GATES ---

      // GATE 0: Return from Break Priority
      // If we are in a break and it's time to return, we MUST do that first to 
      // restore the program's "clock" and shift the timeline.
      if (scheduler.isBreakActive && (scheduler.pausedItemId || scheduler.activeBreakId)) {
        const activeBreak = breakTimeline.find(i => i.id === scheduler.activeBreakId);
        // Break finished OR it's no longer in the schedule
        if (!activeBreak || now >= ((scheduler.playbackStartTime || 0) + (activeBreak.duration))) {
          
          // Find what SHOULD be playing now (likely the next part of the split program)
          const nextItem = programTimeline.find(p => {
             const start = p.startTime || 0;
             return now >= start && now < (start + p.duration);
          });

          if (nextItem || scheduler.pausedItemId) {
            const targetItem = nextItem || programTimeline.find(i => i.id === scheduler.pausedItemId);
            if (targetItem) {
              console.log(`[Scheduler] Break finished. Returning to program ${targetItem.sceneName}`);
              
              // Soft return: go back 2 seconds for smoothness
              // But we only rewind if it's actually the same media source or we have an offset
              const SMOOTHNESS_OFFSET = 2000;
              
              // If we are starting 'nextItem' (Part B), we seek to its mediaOffsetMs minus rewind
              // If we are somehow still in 'pausedItemId' (Part A), we seek to pausedCursor minus rewind
              let targetCursor = 0;
              if (nextItem) {
                targetCursor = Math.max(0, (nextItem.mediaOffsetMs || 0) - SMOOTHNESS_OFFSET);
              } else {
                targetCursor = Math.max(0, (scheduler.pausedCursor || 0) - SMOOTHNESS_OFFSET);
              }
              
              await obsService.switchScene(targetItem.sceneName);
              await new Promise(r => setTimeout(r, 300));
              
              const sourceName = await obsService.findMediaSourceRecursive(targetItem.sceneName);
              if (sourceName) {
                await obsService.resumeMedia(sourceName);
                await new Promise(r => setTimeout(r, 100));
                await obsService.setMediaCursor(sourceName, targetCursor);
              }

              setScheduler({
                isBreakActive: false,
                activeBreakId: null,
                breakStartedAt: null,
                currentItemId: targetItem.id,
                playbackStartTime: now - (nextItem ? 0 : (scheduler.pausedCursor || 0)), // Adjust clock anchor
                pausedItemId: null,
                pausedCursor: null
              });
              return;
            }
          }
        }
      }

      // GATE 1: Interruption & Transition Check
      // If we have a scheduled item now, and it's different from what we think is playing
      if (currentScheduled && currentScheduled.id !== scheduler.currentItemId) {
        
        // CASE: Scheduled Break Interruption
        if (currentScheduled.type === 'BREAK' && scheduler.currentItemId && !scheduler.isBreakActive) {
          const currentProg = programTimeline.find(i => i.id === scheduler.currentItemId);
          if (currentProg) {
            console.log(`[Scheduler] Interrupting program ${currentProg.sceneName} for break ${currentScheduled.sceneName}`);
            
            let cursor = now - (scheduler.playbackStartTime || 0);
            const sourceName = await obsService.findMediaSourceRecursive(currentProg.sceneName);
            
            if (sourceName) {
              const status = await obsService.getMediaStatus(sourceName);
              if (status.mediaCursor > 0) {
                cursor = status.mediaCursor;
              }
              await obsService.pauseMedia(sourceName);
            }

            await obsService.switchScene(currentScheduled.sceneName);
            setScheduler({
              isBreakActive: true,
              activeBreakId: currentScheduled.id,
              breakStartedAt: now, // Mark exactly when break started
              currentItemId: currentScheduled.id,
              playbackStartTime: now,
              pausedItemId: currentProg.id,
              pausedCursor: cursor
            });
            return;
          }
        }

        // CASE: Standard Transition (Program to Program or Empty to Item)
        console.log(`[Scheduler] Transitioning to ${currentScheduled.sceneName}`);
        await obsService.switchScene(currentScheduled.sceneName);
        
        const sourceName = await obsService.findMediaSourceRecursive(currentScheduled.sceneName);
        if (sourceName) {
          const offset = Math.max(0, now - (currentScheduled.startTime || now));
          const targetCursor = (currentScheduled.mediaOffsetMs || 0) + offset;
          // Set cursor if we are jumping into the middle of a video OR if it has an offset
          if (targetCursor > 500) {
            await obsService.setMediaCursor(sourceName, targetCursor);
          }
        }

        setScheduler({ 
          currentItemId: currentScheduled.id, 
          playbackStartTime: currentScheduled.startTime || now,
          isBreakActive: currentScheduled.type === 'BREAK'
        });
        return;
      }

      // GATE 2: Completion Check
      // If nothing is scheduled now, OR we reached the end of the current active item
      if (scheduler.currentItemId) {
        const activeItem = allItems.find(i => i.id === scheduler.currentItemId);
        
        // If the item is no longer in the schedule (deleted) or its time passed
        if (!activeItem || now >= ((scheduler.playbackStartTime || 0) + (activeItem?.duration || 0))) {
          console.log(`[Scheduler] Finished active item ${activeItem?.sceneName}`);

          // Otherwise, clear state
          setScheduler({ currentItemId: null, playbackStartTime: null, isBreakActive: false });
        }
      }
    };

    scheduleTimer.current = setInterval(runEngine, 1000);
    return () => {
      if (scheduleTimer.current) clearInterval(scheduleTimer.current);
    };
  }, [scheduler.isActive, scheduler.currentItemId, programTimeline, breakTimeline, obsStatus.connected]);

  const toggleScheduler = () => {
    if (scheduler.isActive) {
      setScheduler({ isActive: false });
    } else {
      startPlayout();
    }
  };

  const handleTriggerBreak = async () => {
    if (!scheduler.isActive || breakTimeline.length === 0 || scheduler.isBreakActive) return;
    const now = Date.now();

    const firstBreak = breakTimeline[0];
    const currentProg = programTimeline.find(i => i.id === scheduler.currentItemId);
    
    let cursor = 0;

    if (currentProg) {
      // Find source and cursor position
      const sourceName = await obsService.findMediaSourceRecursive(currentProg.sceneName);
      cursor = now - (scheduler.playbackStartTime || 0);

      if (sourceName) {
        const status = await obsService.getMediaStatus(sourceName);
        if (status.mediaCursor > 0) {
          cursor = status.mediaCursor;
        }
        await obsService.pauseMedia(sourceName);
      }
    }

    // Switch to break
    await obsService.switchScene(firstBreak.sceneName);

    // Perform the logic shift in the store
    const { insertBreakAtRuntime } = useStore.getState();
    insertBreakAtRuntime(firstBreak.id, now);

    setScheduler({
      isBreakActive: true,
      activeBreakId: firstBreak.id,
      breakStartedAt: now,
      currentItemId: firstBreak.id,
      playbackStartTime: now,
      pausedItemId: currentProg?.id || null,
      pausedCursor: currentProg ? cursor : null
    });
  };

  return (
    <div className="flex items-center gap-6 p-4 px-8 bg-obs-header/90 backdrop-blur-3xl border border-white/5 rounded-full shadow-2xl pointer-events-auto ring-1 ring-white/5">
      {/* OBS Controls */}
      <div className="flex items-center gap-5 border-r border-white/10 pr-6">
         <button 
          onClick={() => {}} // Placeholder
          className="flex flex-col items-center justify-center gap-1 group transition-all"
         >
           <Radio className="w-4 h-4 text-slate-500 group-hover:text-red-500 transition-colors" />
           <span className="text-[8px] font-bold tracking-widest text-slate-600 uppercase">Stream</span>
         </button>
         <button 
          onClick={() => {}} // Placeholder
          className="flex flex-col items-center justify-center gap-1 group transition-all"
         >
           <Disc className="w-4 h-4 text-slate-500 group-hover:text-slate-300 transition-colors" />
           <span className="text-[8px] font-bold tracking-widest text-slate-600 uppercase">Record</span>
         </button>
      </div>

      {/* Main Action */}
      <div className="flex items-center gap-4">
        <button 
          onClick={toggleScheduler}
          className={cn(
            "w-11 h-11 rounded-lg flex items-center justify-center transition-all shadow-xl active:scale-95",
            scheduler.isActive ? "bg-red-600/20 border border-red-500/30 text-red-500" : "bg-obs-accent text-white shadow-obs-accent/20"
          )}
        >
          {scheduler.isActive ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4 translate-x-0.5" />}
        </button>

        <div className="flex flex-col min-w-[100px]">
           <span className="text-[9px] font-bold tracking-widest text-slate-500 uppercase">
             Playout
           </span>
           <span className={cn(
             "text-xs font-black tracking-tight uppercase italic",
             scheduler.isActive ? "text-red-500" : "text-slate-300"
           )}>
             {scheduler.isActive ? 'Active Engine' : 'Engine Standby'}
           </span>
        </div>
      </div>

      <div className="h-8 w-px bg-white/10 mx-2" />

      {/* Break Trigger */}
      <div className="flex items-center gap-4">
        <button 
          onClick={handleTriggerBreak}
          disabled={!scheduler.isActive || scheduler.isBreakActive || breakTimeline.length === 0}
          className="px-5 py-2.5 rounded-lg bg-obs-accent text-white disabled:opacity-20 disabled:cursor-not-allowed transition-all shadow-lg shadow-obs-accent/10 text-[9px] font-black uppercase tracking-widest"
        >
          Force Break
        </button>

        <button 
          onClick={resetScheduler}
          className="p-2.5 bg-slate-800/50 hover:bg-slate-700/50 rounded-lg transition-colors border border-white/5"
        >
          <RotateCcw className="w-4 h-4 text-slate-400" />
        </button>
      </div>
    </div>
  );
}
