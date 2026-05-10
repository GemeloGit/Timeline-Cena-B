import React, { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';
import { obsService } from '../lib/obs';
import { Search, Film, RefreshCw, Info, Link2 } from 'lucide-react';
import { formatTime, cn } from '../lib/utils';
import { motion } from 'motion/react';
import { SceneDurationInfo } from '../types';

import { useDraggable } from '@dnd-kit/core';

function DraggableScene({ scene, sceneData, index, onAddToProgram, onAddToBreak }: any) {
  const info: SceneDurationInfo = sceneData[scene.name];
  const duration = info?.mediaDurationMs || 0;
  
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `library-${scene.name}`,
    data: {
      type: 'library-item',
      scene: {
        name: scene.name,
        duration: duration > 0 ? duration : 30000,
        mediaInfo: info
      }
    }
  });

  const getStatusLabel = () => {
    if (!info) return 'SEARCHING...';
    if (info.error) return info.error.toUpperCase();
    if (info.mediaSourceName) return info.mediaSourceName.toUpperCase();
    return 'NO MEDIA';
  };

  return (
    <motion.div 
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.05 }}
      style={{ opacity: isDragging ? 0.4 : 1 }}
      className="group bg-slate-800/40 p-3 rounded-lg border border-white/5 hover:border-obs-accent/50 cursor-move transition-all relative overflow-hidden"
    >
      <div className="flex flex-col gap-1 relative z-10">
        <span className="text-xs font-bold text-slate-200 truncate uppercase tracking-tight">{scene.name}</span>
        
        <div className="flex flex-col gap-0.5 mt-1">
          <div className="flex justify-between items-center text-[9px] font-mono">
            <span className={cn(
              "truncate max-w-[120px]",
              info?.mediaSourceName ? "text-obs-accent" : "text-slate-500"
            )}>
              {info?.resolvedFromSubscene && <Link2 className="inline w-2 h-2 mr-1" />}
              {getStatusLabel()}
            </span>
            {duration > 0 ? (
              <span className="text-white font-bold">{formatTime(duration)}</span>
            ) : (
              <span className="text-slate-600">--:--</span>
            )}
          </div>
          {info?.resolvedFromSubscene && (
            <div className="text-[8px] text-slate-600 truncate italic">
              via: {info.path.slice(1, -1).join(' > ')}
            </div>
          )}
        </div>
        
        <div className="flex gap-2 mt-2 opacity-0 group-hover:opacity-100 transition-all">
          <button 
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => onAddToProgram(scene.name)}
            className="flex-1 bg-obs-accent/20 border border-obs-accent/40 text-obs-accent rounded py-1 text-[9px] font-bold uppercase tracking-tighter"
          >
            Program
          </button>
          <button 
             onMouseDown={(e) => e.stopPropagation()}
             onClick={() => onAddToBreak(scene.name)}
            className="flex-1 bg-obs-break/20 border border-obs-break/40 text-obs-break rounded py-1 text-[9px] font-bold uppercase tracking-tighter"
          >
            Break
          </button>
        </div>
      </div>
    </motion.div>
  );
}

export function SceneLibrary() {
  const { scenes, setScenes, addToProgram, addToBreak, obsStatus } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [sceneData, setSceneData] = useState<Record<string, SceneDurationInfo>>({});

  const handleAddToProgram = async (sceneName: string) => {
    let info = sceneData[sceneName];
    if (!info || info.mediaDurationMs === 0) {
      try {
        info = await obsService.resolvePrimaryMediaForScene(sceneName, true);
        // Atualiza a biblioteca para refletir a nova duração, se houver
        setSceneData(prev => ({ ...prev, [sceneName]: info }));
      } catch (e) {}
    }
    addToProgram({ 
      sceneName, 
      duration: info?.mediaDurationMs && info.mediaDurationMs > 0 ? info.mediaDurationMs : 30000,
      mediaInfo: info 
    });
  };

  const handleAddToBreak = async (sceneName: string) => {
    let info = sceneData[sceneName];
    if (!info || info.mediaDurationMs === 0) {
      try {
        info = await obsService.resolvePrimaryMediaForScene(sceneName, true);
        setSceneData(prev => ({ ...prev, [sceneName]: info }));
      } catch (e) {}
    }
    addToBreak({ 
      sceneName, 
      duration: info?.mediaDurationMs && info.mediaDurationMs > 0 ? info.mediaDurationMs : 30000,
      mediaInfo: info 
    });
  };

  const fetchSceneData = async () => {
    if (!obsStatus.connected) return;
    setLoading(true);
    console.log('[OBS] Iniciando varredura recursiva de cenas...');
    try {
      const freshScenes = await obsService.getScenes();
      setScenes(freshScenes);

      const newData: Record<string, SceneDurationInfo> = {};
      
      // Process scenes in parallel
      await Promise.all(freshScenes.map(async (scene) => {
        try {
          const info = await obsService.resolvePrimaryMediaForScene(scene.name, true);
          newData[scene.name] = info;
        } catch (sceneError) {
          console.error(`[OBS] Erro ao processar cena ${scene.name}:`, sceneError);
          newData[scene.name] = { 
            sceneName: scene.name, 
            mediaSourceName: null, 
            mediaInputKind: null, 
            mediaDurationMs: 0, 
            resolvedFromSubscene: false, 
            path: [scene.name],
            error: 'Erro de processamento'
          };
        }
      }));

      setSceneData(newData);
    } catch (e) {
      console.error('[OBS] Erro fatal ao buscar dados das cenas:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (obsStatus.connected) {
      fetchSceneData();
    }
  }, [obsStatus.connected]);

  const filteredScenes = scenes.filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <div className="flex flex-col h-full bg-[#0a0f1d] border-r border-white/5 overflow-hidden">
      <div className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Scene Library</h2>
          </div>
          <button 
            onClick={fetchSceneData}
            disabled={loading}
            className="p-1.5 hover:bg-white/10 rounded transition-colors text-slate-500 hover:text-white"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
          </button>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-600" />
          <input 
            type="text" 
            placeholder="Search scenes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-slate-900 border border-white/5 rounded-lg py-1.5 pl-9 pr-4 text-xs focus:outline-none focus:border-obs-accent/50 transition-all font-mono text-slate-300"
          />
        </div>
      </div>

      <div className="flex-1 relative overflow-hidden min-h-0">
        <div className="absolute inset-0 overflow-y-auto p-4 space-y-2 custom-scrollbar">
          {filteredScenes.length === 0 && (
            <div className="flex flex-col items-center justify-center h-40 text-slate-700 space-y-2">
               <Film className="w-8 h-8 opacity-10" />
               <p className="text-[10px] uppercase tracking-tighter">No scenes found</p>
            </div>
          )}

          {filteredScenes.map((scene, i) => (
            <DraggableScene 
              key={scene.name}
              scene={scene}
              sceneData={sceneData}
              index={i}
              onAddToProgram={handleAddToProgram}
              onAddToBreak={handleAddToBreak}
            />
          ))}
        </div>
      </div>
      
      <div className="p-4 bg-obs-bg mt-auto border-t border-white/5">
        <div className="p-4 bg-obs-accent/5 rounded-xl border border-obs-accent/10">
          <div className="flex items-center gap-2 mb-1">
            <Info className="w-3 h-3 text-obs-accent" />
            <div className="text-[10px] text-obs-accent font-bold uppercase tracking-widest">Configuração OBS</div>
          </div>
          <p className="text-[9px] text-slate-400 font-medium leading-tight">
            Em cada fonte de mídia, a opção <span className="text-white italic font-bold">"Fechar arquivo quando inativo"</span> deve estar <span className="text-red-400 font-bold underline">DESMARCADA</span> para que o sistema consiga ler a duração corretamente (mesmo se a cena estiver invisível).
          </p>
          <div className="mt-2 pt-2 border-t border-white/5 text-[9px] text-slate-600 font-mono">
            ESTADO: {obsStatus.connected ? 'OK' : 'OFFLINE'}<br/>
            CENAS: {scenes.length}
          </div>
        </div>
      </div>
    </div>
  );
}
