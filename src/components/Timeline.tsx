import React from 'react';
import { useStore } from '../store/useStore';
import { formatTime, cn } from '../lib/utils';
import { Trash2, GripVertical, AlertCircle, Clock, Video } from 'lucide-react';
import { motion, Reorder } from 'motion/react';

import { useDroppable, useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { format } from 'date-fns';

import { PIXELS_PER_SECOND, TIMELINE_BASE_OFFSET } from '../lib/constants';

interface TimelineItemProps {
  key?: string | number;
  item: any;
  type: 'PROGRAM' | 'BREAK';
  isActive: boolean;
  isPaused: boolean;
  isSelected?: boolean;
  onRemove: (id: string) => void;
  onClick: (id: string) => void;
  baseTime: number;
}

function TimelineClip({ item, type, isActive, isPaused, isSelected, onRemove, onClick, baseTime }: TimelineItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    isDragging
  } = useDraggable({
    id: item.id,
    data: {
      type,
      sceneName: item.sceneName,
      duration: item.duration,
      startTime: item.startTime
    }
  });

  const width = Math.max(40, (item.duration / 1000) * PIXELS_PER_SECOND);
  const startTime = item.startTime || baseTime;
  const left = ((startTime - baseTime) / 1000) * PIXELS_PER_SECOND;

  const style = {
    transform: CSS.Translate.toString(transform),
    left: `${left}px`,
    width: `${width}px`,
    opacity: isDragging ? 0.3 : 1,
    zIndex: isDragging ? 50 : 10
  };

  return (
    <div 
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={(e) => {
        e.stopPropagation();
        onClick(item.id);
      }}
      className={cn(
        "absolute h-[70px] rounded-2xl border-2 p-3 pb-2 flex flex-col justify-between transition-all group overflow-hidden cursor-move shrink-0",
        type === 'PROGRAM' 
          ? "bg-[#2a315e] border-[#3f4b8e] text-white shadow-xl"
          : "bg-[#4a2b25] border-[#723e32] text-white shadow-xl",
        isActive && "ring-2 ring-white/50 border-white/50",
        isSelected && "ring-2 ring-yellow-500 border-yellow-500 z-[60]",
        isPaused && "opacity-80"
      )}
    >
      <div className="flex flex-col gap-1 relative z-10 pointer-events-none">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-white/50 font-bold">{format(startTime, 'HH:mm:ss')}</span>
          <p className="text-[10px] font-black truncate uppercase tracking-widest flex-1">{item.sceneName}</p>
          
          <button 
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => onRemove(item.id)}
            className="p-1 opacity-0 group-hover:opacity-100 hover:bg-white/10 rounded transition-all text-white pointer-events-auto -mt-1"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="flex justify-center items-end pointer-events-none">
        <span className="text-[11px] font-mono text-white/40 font-bold">
          {formatTime(item.duration)}
        </span>
      </div>

      {isActive && (
         <div className={cn(
           "absolute bottom-0 left-0 h-1",
           type === 'PROGRAM' ? "bg-blue-400" : "bg-orange-400",
           "w-2/3 shadow-[0_0_15px_rgba(255,255,255,0.5)] transition-all"
         )} />
      )}
    </div>
  );
}

export function Timeline() {
  const { 
    programTimeline, 
    breakTimeline, 
    removeFromProgram, 
    removeFromBreak, 
    scheduler,
    selectedItemId,
    setSelectedItemId
  } = useStore();

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't delete if we are typing in an input
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedItemId) {
          removeFromProgram(selectedItemId);
          removeFromBreak(selectedItemId);
          setSelectedItemId(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedItemId, removeFromProgram, removeFromBreak, setSelectedItemId]);

  const { setNodeRef: setProgramRef } = useDroppable({ id: 'program-droppable' });
  const { setNodeRef: setBreakRef } = useDroppable({ id: 'break-droppable' });

  // Stable anchor for the editor when not playing
  const baseTime = scheduler.startTime || 0;
  
  const [scrollX, setScrollX] = React.useState(0);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  const currentTime = scheduler.isActive ? scheduler.currentTime : baseTime;
  const playheadX = ((currentTime - baseTime) / 1000) * PIXELS_PER_SECOND;

  // Auto-scroll when playing
  React.useEffect(() => {
    if (scheduler.isActive && scrollContainerRef.current) {
        const viewportWidth = scrollContainerRef.current.clientWidth;
        setScrollX(playheadX - viewportWidth / 3);
    }
  }, [playheadX, scheduler.isActive]);

  const handleWheel = (e: React.WheelEvent) => {
    setScrollX(prev => Math.max(0, prev + e.deltaX + e.deltaY));
  };

  const [isDraggingScroll, setIsDraggingScroll] = React.useState(false);

  const handleScrollbarClick = (e: React.MouseEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const percent = (e.clientX - rect.left) / rect.width;
    setScrollX(Math.max(0, percent * 50000));
  };

  const handleScrollbarMouseDown = () => setIsDraggingScroll(true);

  React.useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (!isDraggingScroll) return;
      const scrollBar = document.getElementById('timeline-scrollbar-track');
      if (!scrollBar) return;
      
      const rect = scrollBar.getBoundingClientRect();
      const percent = Math.min(Math.max(0, (e.clientX - rect.left) / rect.width), 1);
      setScrollX(percent * 50000);
    };

    const handleGlobalMouseUp = () => setIsDraggingScroll(false);

    if (isDraggingScroll) {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [isDraggingScroll]);

  return (
    <div 
      id="timeline-scroll-container"
      data-scroll-x={scrollX}
      className="flex-1 bg-[#121217] border-t border-white/5 relative overflow-hidden flex flex-col select-none"
      onWheel={handleWheel}
      ref={scrollContainerRef}
    >
      {/* Time Header */}
      <div className="flex h-10 bg-[#0c0c10] border-b border-white/5 shrink-0 overflow-hidden relative z-20">
        <div className="w-24 shrink-0 border-r border-white/5 flex items-center justify-center text-[10px] text-white/30 font-black uppercase tracking-widest bg-[#0c0c10] z-30">
          Timeline
        </div>
        <div 
          className="flex-1 flex relative items-center" 
          style={{ transform: `translateX(${-scrollX + TIMELINE_BASE_OFFSET}px)` }}
        >
           <div className="absolute inset-0 flex" style={{ width: '100000px' }}>
              {Array.from({ length: 480 }).map((_, i) => (
                <div key={i} className="w-[120px] border-r border-white/5 flex items-center px-4 text-[9px] text-white/20 font-mono shrink-0 h-full">
                  {format(new Date(baseTime + i * 30000), 'HH:mm:ss')}
                </div>
              ))}
           </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar overflow-x-hidden relative">
        {/* Track: PROGRAM */}
        <div className="flex h-32 items-center border-b border-white/5 relative group/track">
          <div className="w-24 px-4 py-2 shrink-0 h-full border-r border-white/5 flex items-center bg-[#0c0c10] z-20 relative">
            <span className="text-[10px] font-black text-white/40 uppercase vertical-text tracking-widest">Program</span>
          </div>
          <div 
            ref={setProgramRef}
            className="flex-1 h-full relative"
          >
            <div 
               className="h-full relative transition-transform duration-100 ease-out"
               style={{ transform: `translateX(${-scrollX + TIMELINE_BASE_OFFSET}px)` }}
            >
                {programTimeline.map(item => (
                  <TimelineClip 
                    key={item.id}
                    item={item}
                    type="PROGRAM"
                    isActive={scheduler.currentItemId === item.id}
                    isPaused={scheduler.pausedItemId === item.id}
                    isSelected={selectedItemId === item.id}
                    onRemove={removeFromProgram}
                    onClick={setSelectedItemId}
                    baseTime={baseTime}
                  />
                ))}

                {/* Bridges for split items to show they are connected */}
                {programTimeline.map((item, idx) => {
                  const next = programTimeline[idx+1];
                  if (!next) return null;
                  const end = (item.startTime || 0) + item.duration;
                  const start = next.startTime || 0;
                  const gap = start - end;
                  if (item.sceneName === next.sceneName && gap > 0) {
                    const left = ((end - baseTime) / 1000) * PIXELS_PER_SECOND;
                    const width = (gap / 1000) * PIXELS_PER_SECOND;
                    return (
                      <div 
                        key={`bridge-${item.id}`}
                        className="absolute h-[70px] bg-[#2a315e]/20 border-y-2 border-dashed border-[#3f4b8e]/30 z-[5] pointer-events-none flex items-center justify-center"
                        style={{ 
                          left: `${left}px`, 
                          width: `${width}px`, 
                          top: '50%', 
                          transform: 'translateY(-50%)',
                          borderRadius: '4px'
                        }}
                      >
                         <div className="absolute inset-0 bg-black/60 mix-blend-multiply rounded-sm" />
                      </div>
                    );
                  }
                  return null;
                })}
            </div>
          </div>
        </div>

        {/* Track: BREAK */}
        <div className="flex h-32 items-center bg-white/1 border-b border-white/5 relative group/track">
          <div className="w-24 px-4 py-2 shrink-0 h-full border-r border-white/5 flex items-center bg-[#0c0c10] z-20 relative">
            <span className="text-[10px] font-black text-[#723e32] uppercase vertical-text tracking-widest">Break</span>
          </div>
          <div 
            ref={setBreakRef}
            className="flex-1 h-full relative"
          >
            <div 
               className="h-full relative transition-transform duration-100 ease-out"
               style={{ transform: `translateX(${-scrollX + TIMELINE_BASE_OFFSET}px)` }}
            >
                {breakTimeline.map(item => (
                  <React.Fragment key={item.id}>
                    {/* Vertical Guides - Linking to Program Track */}
                    <div 
                      className="absolute top-[-110px] h-[110px] border-x border-dashed border-[#723e32]/30 pointer-events-none"
                      style={{ 
                        left: `${((item.startTime || baseTime) - baseTime) / 1000 * PIXELS_PER_SECOND}px`,
                        width: `${(item.duration / 1000) * PIXELS_PER_SECOND}px`,
                        zIndex: 0
                      }}
                    />
                    <TimelineClip 
                      item={item}
                      type="BREAK"
                      isActive={scheduler.currentItemId === item.id}
                      isPaused={scheduler.pausedItemId === item.id}
                      isSelected={selectedItemId === item.id}
                      onRemove={removeFromBreak}
                      onClick={setSelectedItemId}
                      baseTime={baseTime}
                    />
                  </React.Fragment>
                ))}
            </div>
          </div>
        </div>

        {/* Playhead Reference Line (The Needle) */}
        <div 
          className={cn(
            "absolute top-0 w-px h-full bg-red-600 z-40 shadow-[0_0_15px_rgba(220,38,38,0.8)] pointer-events-none transition-transform duration-100",
            !scheduler.isActive && "opacity-50"
          )}
          style={{ transform: `translateX(${96 + TIMELINE_BASE_OFFSET + (scheduler.isActive ? playheadX - scrollX : 0)}px)` }}
        >
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-3 bg-red-600 rotate-45 border border-white/20"></div>
          {scheduler.isActive && (
            <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-red-600 text-[9px] font-black text-white px-2 py-0.5 rounded shadow-lg uppercase whitespace-nowrap">On Air</div>
          )}
        </div>
      </div>

      {/* Horizontal Scrollbar */}
      <div className="h-4 bg-[#0a0a0a] border-t border-white/5 relative shrink-0 flex items-center px-24 overflow-hidden">
        <div className="absolute left-0 w-24 h-full bg-[#0a0a0a] z-10 border-r border-white/10 flex items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-slate-700" />
        </div>
        <div 
          id="timeline-scrollbar-track"
          className="flex-1 h-2 bg-white/5 rounded-full relative cursor-pointer group"
          onClick={handleScrollbarClick}
        >
          <div 
            className="absolute top-0 h-full bg-white/30 rounded-full group-hover:bg-white/40 transition-colors cursor-grab active:cursor-grabbing"
            style={{ 
              width: '10%',
              left: `${(scrollX / 50000) * 90}%`
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              handleScrollbarMouseDown();
            }}
          />
        </div>
      </div>
    </div>
  );
}
