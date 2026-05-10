import React, { useState, useEffect, useRef } from 'react';
import { useStore } from './store/useStore';
import { obsService } from './lib/obs';
import { ConnectionModal } from './components/ConnectionModal';
import { SceneLibrary } from './components/SceneLibrary';
import { Timeline } from './components/Timeline';
import { OnAirZone } from './components/OnAirZone';
import { SchedulerControls } from './components/SchedulerControls';
import { formatAbsoluteTime, cn } from './lib/utils';
import { Monitor, Settings, Play, Square, Radio, Clock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

import { 
  DndContext, 
  DragOverlay, 
  closestCorners, 
  KeyboardSensor, 
  PointerSensor, 
  useSensor, 
  useSensors,
  DragEndEvent,
  DragStartEvent
} from '@dnd-kit/core';
import { 
  arrayMove, 
  SortableContext, 
  sortableKeyboardCoordinates, 
  rectSortingStrategy 
} from '@dnd-kit/sortable';

import { PIXELS_PER_SECOND, TIMELINE_BASE_OFFSET } from './lib/constants';

export default function App() {
  const { 
    obsStatus, 
    setObsStatus, 
    scheduler, 
    setScheduler, 
    resetScheduler,
    programTimeline,
    setProgramTimeline,
    breakTimeline,
    setBreakTimeline,
    addToProgram,
    addToBreak
  } = useStore();
  
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeData, setActiveData] = useState<any>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
    setActiveData(event.active.data.current);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    setActiveData(null);

    if (!over) return;

    const activeData = active.data.current;
    const overId = over.id as string;

    const { addToProgram, addToBreak, programTimeline, breakTimeline, scheduler, setProgramTimeline, setBreakTimeline } = useStore.getState();
    const baseTime = scheduler.startTime || 0;

    let targetStartTime: number | undefined = undefined;
    const overData = over.data.current;

    if (active.rect.current.translated && over.rect) {
      // Find the absolute container if we dropped on a track or clip
      const timelineEl = document.getElementById('timeline-scroll-container');
      const trackDroppable = document.querySelector('[data-droppable="true"]'); // we need the left offset of the track
      const scrollX = timelineEl ? parseFloat(timelineEl.getAttribute('data-scroll-x') || '0') : 0;
      
      const dropLeft = active.rect.current.translated.left;
      const trackLeft = timelineEl ? timelineEl.getBoundingClientRect().left + 96 : 0; // 96px is sidebar width approx
      
      const actualPixelX = (dropLeft - trackLeft) + scrollX - TIMELINE_BASE_OFFSET;
      targetStartTime = baseTime + (actualPixelX / PIXELS_PER_SECOND) * 1000;
      targetStartTime = Math.max(baseTime, targetStartTime);
    }

    // Draggable from Library to Timeline
    if (activeData?.type === 'library-item') {
      const sceneData = activeData.scene;

      if (overId === 'program-droppable' || overData?.type === 'PROGRAM') {
        addToProgram({ 
          sceneName: sceneData.name, 
          duration: sceneData.duration
        }, targetStartTime);
      } else if (overId === 'break-droppable' || overData?.type === 'BREAK') {
        addToBreak({ 
          sceneName: sceneData.name, 
          duration: sceneData.duration
        }, targetStartTime);
      }
      return;
    }

    // Moving existing items in Program Timeline
    if (activeData?.type === 'PROGRAM' && targetStartTime !== undefined) {
      const { removeFromProgram } = useStore.getState();
      const itemToMove = programTimeline.find(i => i.id === active.id);
      
      if (itemToMove) {
        removeFromProgram(active.id as string);
        addToProgram({ ...itemToMove, id: active.id as string }, targetStartTime);
      }
      return;
    }

    // Moving existing items in Break Timeline
    if (activeData?.type === 'BREAK' && targetStartTime !== undefined) {
      const { removeFromBreak } = useStore.getState();
      const itemToMove = breakTimeline.find(i => i.id === active.id);
      
      if (itemToMove) {
        removeFromBreak(active.id as string);
        addToBreak({ ...itemToMove, id: active.id as string }, targetStartTime);
      }
      return;
    }
  };
  const [showConfig, setShowConfig] = useState(!obsStatus.connected);
  const [now, setNow] = useState(new Date());

  // Clock tick
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
      if (scheduler.isActive) {
        setScheduler({ currentTime: Date.now() });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [scheduler.isActive]);

  return (
    <div className="min-h-screen bg-[#050505] text-gray-200 font-sans selection:bg-purple-500/30 overflow-hidden flex flex-col">
      {/* Header */}
      <header className="h-16 bg-obs-header border-b border-white/10 flex items-center justify-between px-6 shrink-0 relative z-10">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className={cn(
              "w-3 h-3 rounded-full shadow-[0_0_8px]",
              obsStatus.connected ? "bg-green-500 shadow-green-500/50" : "bg-red-500 shadow-red-500/50"
            )} />
            <span className={cn(
              "text-xs font-bold uppercase tracking-widest",
              obsStatus.connected ? "text-green-400" : "text-red-400"
            )}>
              {obsStatus.connected ? 'OBS Connected' : 'OBS Disconnected'}
            </span>
            {obsStatus.connected && (
              <span className="text-xs text-slate-500 font-mono">{obsStatus.host}:{obsStatus.port}</span>
            )}
          </div>
          <div className="h-4 w-px bg-white/10 mx-2" />
          <h1 className="font-black text-lg tracking-tighter italic text-white uppercase">
            Remote Scheduler <span className="text-obs-accent font-normal lowercase not-italic">v5.0</span>
          </h1>
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-3 px-4 py-1.5 bg-white/5 rounded border border-white/10">
            <Clock className="w-3.5 h-3.5 text-obs-accent" />
            <span className="font-mono text-xs font-bold tracking-wider text-slate-300">
              {formatAbsoluteTime(now)}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <button 
              onClick={() => setShowConfig(true)}
              className="p-2 hover:bg-white/10 rounded transition-colors group"
            >
              <Settings className="w-5 h-5 text-slate-400 group-hover:text-white transition-colors" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <DndContext 
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <main className="flex-1 flex overflow-hidden">
          {/* Left Side: Library */}
          <aside className="w-64 bg-obs-bg border-r border-white/5 flex flex-col shrink-0 overflow-hidden">
            <SceneLibrary />
          </aside>

          {/* Center: On-Air & Timeline */}
          <div className="flex-1 flex flex-col overflow-hidden">
             <OnAirZone />
             <Timeline />
          </div>

          {/* Bottom Controls (Persistent) */}
          <div className="absolute bottom-6 right-6 pointer-events-none z-20">
             <SchedulerControls />
          </div>
        </main>
        
        <DragOverlay>
          {activeId && activeData ? (
            <div className="bg-obs-accent p-3 rounded-lg border border-white/20 shadow-2xl opacity-80 min-w-[200px]">
              <span className="text-xs font-bold text-white uppercase">{activeData.scene?.name || activeData.sceneName}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Modals */}
      <AnimatePresence>
        {showConfig && (
          <ConnectionModal onClose={() => setShowConfig(false)} />
        )}
      </AnimatePresence>

      <div className="fixed inset-0 pointer-events-none z-[-1] overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-600/10 blur-[120px] rounded-full" />
      </div>
    </div>
  );
}
