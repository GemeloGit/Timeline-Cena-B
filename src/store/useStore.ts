import { create } from 'zustand';
import { 
  TimelineItem, 
  OBSScene, 
  OBSConnectionStatus, 
  SchedulerState 
} from '../types';

interface AppState {
  // Connection
  obsStatus: OBSConnectionStatus;
  setObsStatus: (status: Partial<OBSConnectionStatus>) => void;
  
  // Scenes & Source Data
  scenes: OBSScene[];
  setScenes: (scenes: OBSScene[]) => void;
  
  // Timeline
  programTimeline: TimelineItem[];
  breakTimeline: TimelineItem[];
  
  setProgramTimeline: (timeline: TimelineItem[]) => void;
  setBreakTimeline: (timeline: TimelineItem[]) => void;
  
  addToProgram: (item: Omit<TimelineItem, 'id' | 'type'> & { id?: string }, startTime?: number) => void;
  addToBreak: (item: Omit<TimelineItem, 'id' | 'type'> & { id?: string }, startTime?: number) => void;
  removeFromProgram: (id: string) => void;
  removeFromBreak: (id: string) => void;
  updateItemStartTime: (id: string, type: 'PROGRAM' | 'BREAK', startTime: number) => void;
  shiftProgramTimeline: (sinceTime: number, driftMs: number) => void;
  insertBreakAtRuntime: (breakId: string, startTime: number) => void;
  
  // Scheduler
  scheduler: SchedulerState;
  setScheduler: (state: Partial<SchedulerState>) => void;
  resetScheduler: () => void;
  startPlayout: () => void;

  // Selection
  selectedItemId: string | null;
  setSelectedItemId: (id: string | null) => void;
}

export const useStore = create<AppState>((set) => ({
  obsStatus: {
    connected: false,
    host: 'localhost',
    port: '4455',
    authenticated: false,
    error: null,
  },
  setObsStatus: (status) => set((state) => ({ obsStatus: { ...state.obsStatus, ...status } })),
  
  scenes: [],
  setScenes: (scenes) => set({ scenes }),
  
  programTimeline: [],
  breakTimeline: [],
  
  setProgramTimeline: (programTimeline) => set({ programTimeline }),
  setBreakTimeline: (breakTimeline) => set({ breakTimeline }),

  selectedItemId: null,
  setSelectedItemId: (id) => set({ selectedItemId: id }),
  
  addToProgram: (item, customStartTime) => set((state) => {
    let startTime = customStartTime;
    if (startTime === undefined) {
      if (state.scheduler.isActive) {
        startTime = state.scheduler.currentTime;
      } else {
        // If stopped, append to the end of the program timeline, or use a default base time
        if (state.programTimeline.length > 0) {
          const lastItem = state.programTimeline[state.programTimeline.length - 1];
          startTime = (lastItem.startTime || 0) + lastItem.duration;
        } else {
          startTime = state.scheduler.startTime || 0;
        }
      }
    }
    
    const duration = item.duration;
    const newProgram: TimelineItem[] = [];

    state.programTimeline.forEach(p => {
      const pStart = p.startTime || 0;
      const pEnd = pStart + p.duration;

      if (pStart < startTime! && pEnd > startTime!) {
        // Split inside
        const partADuration = startTime! - pStart;
        const partBDuration = p.duration - partADuration;
        newProgram.push({ ...p, duration: partADuration });
        newProgram.push({
          ...p,
          id: Math.random().toString(36).substr(2, 9),
          duration: partBDuration,
          startTime: startTime! + duration,
          mediaOffsetMs: (p.mediaOffsetMs || 0) + partADuration
        });
      } else if (pStart >= startTime!) {
        newProgram.push({ ...p, startTime: pStart + duration });
      } else {
        newProgram.push(p);
      }
    });

    newProgram.push({
      ...item,
      id: item.id || Math.random().toString(36).substr(2, 9),
      type: 'PROGRAM',
      startTime: startTime!
    });

    const newBreaks = state.breakTimeline.map(b => {
      const bStart = b.startTime || 0;
      if (bStart >= startTime!) return { ...b, startTime: bStart + duration };
      return b;
    });

    return {
      programTimeline: newProgram.sort((a, b) => (a.startTime || 0) - (b.startTime || 0)),
      breakTimeline: newBreaks.sort((a, b) => (a.startTime || 0) - (b.startTime || 0))
    };
  }),
  
  addToBreak: (item, customStartTime) => set((state) => {
    let startTime = customStartTime;
    if (startTime === undefined) {
      if (state.scheduler.isActive) {
        startTime = state.scheduler.currentTime;
      } else {
        // If stopped, append to the end of the break timeline, or match program's end
        if (state.breakTimeline.length > 0) {
          const lastItem = state.breakTimeline[state.breakTimeline.length - 1];
          startTime = (lastItem.startTime || 0) + lastItem.duration;
        } else {
          startTime = state.scheduler.startTime || 0;
        }
      }
    }
    
    const breakDuration = item.duration;
    const newProgram: TimelineItem[] = [];

    state.programTimeline.forEach(p => {
      const pStart = p.startTime || 0;
      const pEnd = pStart + p.duration;

      if (pStart < startTime! && pEnd > startTime!) {
        const partADuration = startTime! - pStart;
        const partBDuration = p.duration - partADuration;
        newProgram.push({ ...p, duration: partADuration });
        newProgram.push({
          ...p,
          id: Math.random().toString(36).substr(2, 9),
          duration: partBDuration,
          startTime: startTime! + breakDuration,
          mediaOffsetMs: (p.mediaOffsetMs || 0) + partADuration
        });
      } else if (pStart >= startTime!) {
        newProgram.push({ ...p, startTime: pStart + breakDuration });
      } else {
        newProgram.push(p);
      }
    });

    const newBreaks = state.breakTimeline.map(b => {
      const bStart = b.startTime || 0;
      if (bStart >= startTime!) return { ...b, startTime: bStart + breakDuration };
      return b;
    });

    newBreaks.push({
      ...item,
      id: item.id || Math.random().toString(36).substr(2, 9),
      type: 'BREAK',
      startTime: startTime!
    });

    return {
      programTimeline: newProgram.sort((a, b) => (a.startTime || 0) - (b.startTime || 0)),
      breakTimeline: newBreaks.sort((a, b) => (a.startTime || 0) - (b.startTime || 0))
    };
  }),

  insertBreakAtRuntime: (breakId, startTime) => set((state) => {
    const breakItem = state.breakTimeline.find(b => b.id === breakId);
    if (!breakItem) return state;
    const breakDuration = breakItem.duration;
    const newProgram: TimelineItem[] = [];

    state.programTimeline.forEach(p => {
      const pStart = p.startTime || 0;
      const pEnd = pStart + p.duration;

      if (pStart < startTime && pEnd > startTime) {
        const partADuration = startTime - pStart;
        const partBDuration = p.duration - partADuration;
        newProgram.push({ ...p, duration: partADuration });
        newProgram.push({
          ...p,
          id: Math.random().toString(36).substr(2, 9),
          duration: partBDuration,
          startTime: startTime + breakDuration,
          mediaOffsetMs: (p.mediaOffsetMs || 0) + partADuration
        });
      } else if (pStart >= startTime) {
        newProgram.push({ ...p, startTime: pStart + breakDuration });
      } else {
        newProgram.push(p);
      }
    });

    const newBreaks = state.breakTimeline.map(b => {
      if (b.id === breakId) return { ...b, startTime };
      if ((b.startTime || 0) >= startTime && b.id !== breakId) {
        return { ...b, startTime: (b.startTime || 0) + breakDuration };
      }
      return b;
    });

    return {
      programTimeline: newProgram.sort((a, b) => (a.startTime || 0) - (b.startTime || 0)),
      breakTimeline: newBreaks.sort((a, b) => (a.startTime || 0) - (b.startTime || 0))
    };
  }),

  updateItemStartTime: (id, type, startTime) => set((state) => {
    const timeline = type === 'PROGRAM' ? [...state.programTimeline] : [...state.breakTimeline];
    const index = timeline.findIndex(i => i.id === id);
    if (index !== -1) {
      timeline[index] = { ...timeline[index], startTime };
    }
    return type === 'PROGRAM' ? { programTimeline: timeline } : { breakTimeline: timeline };
  }),
  
  removeFromProgram: (id) => set((state) => {
    const itemToRemove = state.programTimeline.find(p => p.id === id);
    if (!itemToRemove) return state;

    const start = itemToRemove.startTime || 0;
    const duration = itemToRemove.duration;

    const newProgram = state.programTimeline.filter(p => p.id !== id).map(p => {
      const pStart = p.startTime || 0;
      if (pStart > start) return { ...p, startTime: pStart - duration };
      return p;
    });

    const newBreaks = state.breakTimeline.map(b => {
      const bStart = b.startTime || 0;
      if (bStart >= start + duration) return { ...b, startTime: bStart - duration };
      return b;
    });

    return {
      programTimeline: newProgram.sort((a, b) => (a.startTime || 0) - (b.startTime || 0)),
      breakTimeline: newBreaks.sort((a, b) => (a.startTime || 0) - (b.startTime || 0))
    };
  }),
  
  removeFromBreak: (id) => set((state) => {
    const breakToRemove = state.breakTimeline.find(b => b.id === id);
    if (!breakToRemove) return state;

    const bStart = breakToRemove.startTime || 0;
    const bDuration = breakToRemove.duration;

    // 1. Remove the break and ripple back everything after it
    const filteredBreaks = state.breakTimeline.filter(b => b.id !== id);
    const rippledBreaks = filteredBreaks.map(b => {
      const start = b.startTime || 0;
      if (start > bStart) return { ...b, startTime: start - bDuration };
      return b;
    });

    const rippledProgram = state.programTimeline.map(p => {
      const start = p.startTime || 0;
      if (start >= bStart + bDuration) return { ...p, startTime: start - bDuration };
      return p;
    });

    // 2. "Heal" the program timeline: merge parts that were split
    const healedProgram: TimelineItem[] = [];
    const sortedProgram = [...rippledProgram].sort((a, b) => (a.startTime || 0) - (b.startTime || 0));

    sortedProgram.forEach(current => {
      if (healedProgram.length === 0) {
        healedProgram.push({ ...current });
        return;
      }
      
      const last = healedProgram[healedProgram.length - 1];
      const lastEnd = (last.startTime || 0) + last.duration;

      // Logic to check if they are the "same" item split by a break
      const isSameScene = last.sceneName === current.sceneName;
      const isTouching = Math.abs(lastEnd - (current.startTime || 0)) < 20; // Tolerance for floating point/offset
      const isContinuous = Math.abs(((last.mediaOffsetMs || 0) + last.duration) - (current.mediaOffsetMs || 0)) < 20;

      if (isSameScene && isTouching && isContinuous) {
        // Merge them back
        last.duration += current.duration;
      } else {
        healedProgram.push({ ...current });
      }
    });

    return {
      programTimeline: healedProgram,
      breakTimeline: rippledBreaks.sort((a, b) => (a.startTime || 0) - (b.startTime || 0))
    };
  }),

  shiftProgramTimeline: (sinceTime, driftMs) => set((state) => ({
    programTimeline: state.programTimeline.map(item => {
      if ((item.startTime || 0) >= sinceTime) {
        return { ...item, startTime: (item.startTime || 0) + driftMs };
      }
      return item;
    })
  })),
  
  scheduler: {
    isActive: false,
    startTime: Date.now(),
    playbackStartTime: null,
    currentItemId: null,
    pausedItemId: null,
    pausedCursor: null,
    isBreakActive: false,
    activeBreakId: null,
    breakStartedAt: null,
    currentTime: Date.now(),
  },
  setScheduler: (update) => set((state) => ({ 
    scheduler: { ...state.scheduler, ...update } 
  })),
  
  resetScheduler: () => set({
    scheduler: {
      isActive: false,
      startTime: Date.now(),
      playbackStartTime: null,
      currentItemId: null,
      pausedItemId: null,
      pausedCursor: null,
      isBreakActive: false,
      activeBreakId: null,
      breakStartedAt: null,
      currentTime: Date.now(),
    }
  }),

  startPlayout: () => set((state) => {
    const now = Date.now();
    const allItems = [...state.programTimeline, ...state.breakTimeline];
    
    if (allItems.length === 0) {
      return { scheduler: { ...state.scheduler, isActive: true, startTime: now, currentTime: now } };
    }

    // Find the earliest start time among all items
    const earliestTime = Math.min(...allItems.map(i => i.startTime || now));
    const offset = now - earliestTime;

    // Shift all items so the timeline starts NOW
    const newProgram = state.programTimeline.map(i => ({
      ...i,
      startTime: (i.startTime || 0) + offset
    }));
    const newBreak = state.breakTimeline.map(i => ({
      ...i,
      startTime: (i.startTime || 0) + offset
    }));

    return {
      programTimeline: newProgram,
      breakTimeline: newBreak,
      scheduler: {
        ...state.scheduler,
        isActive: true,
        startTime: now,
        currentTime: now
      }
    };
  }),
}));
