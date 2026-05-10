import OBSWebSocket from 'obs-websocket-js';
import { MediaStatus, SceneDurationInfo } from '../types';
import { probeMediaDuration } from './utils';

class OBSService {
  private obs: OBSWebSocket;
  
  constructor() {
    this.obs = new OBSWebSocket();
  }

  private fileDurationCache: Record<string, number> = {};
  private sceneInfoCache: Record<string, any> = {};
  private mediaCache: Record<string, number> = {};

  private MEDIA_KINDS = new Set(['ffmpeg_source', 'vlc_source', 'media_source', 'vlc_source_list']);

  async connect(host: string, port: string, password?: string) {
    const url = `ws://${host}:${port}`;
    try {
      const connectPassword = password && password.trim() !== '' ? password : undefined;
      await this.obs.connect(url, connectPassword);
      console.log('[OBS] Connected to', url);
      // Clear caches on new connection
      this.fileDurationCache = {};
      this.sceneInfoCache = {};
      this.mediaCache = {};
      return true;
    } catch (error: any) {
      console.error('[OBS] Connection failed:', error.message);
      throw error;
    }
  }

  async getInputSettingsSafe(inputName: string) {
    try {
      const data = await this.obs.call('GetInputSettings', { inputName });
      return data || {};
    } catch (_) {
      return {};
    }
  }

  async detectDurationFromFilePath(pathValue: string): Promise<number | null> {
    if (!pathValue) return null;
    if (this.fileDurationCache[pathValue]) return this.fileDurationCache[pathValue];

    const normalizePath = (v: string) => {
      if (!v) return '';
      if (/^file:\/\//i.test(v)) return v;
      if (/^[a-zA-Z]:\\/.test(v)) {
        return 'file:///' + v.replace(/\\/g, '/');
      }
      if (/^\//.test(v)) return 'file://' + v;
      return v;
    };

    const src = normalizePath(pathValue);
    
    const duration: number | null = await new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;

      const done = (seconds: number | null) => {
        try {
          video.removeAttribute('src');
          video.load();
        } catch (_) {}
        resolve(Number.isFinite(seconds) && (seconds as number) > 0 ? Math.ceil(seconds as number) : null);
      };

      const timeout = setTimeout(() => done(null), 1500); // Wait up to 1.5s then give up

      video.onloadedmetadata = () => {
        clearTimeout(timeout);
        done(video.duration);
      };

      video.onerror = () => {
        clearTimeout(timeout);
        done(null);
      };

      try {
        video.src = src;
      } catch (_) {
        clearTimeout(timeout);
        done(null);
      }
    });

    if (duration) this.fileDurationCache[pathValue] = duration;
    return duration;
  }

  private extractCandidatePaths(settings: any): string[] {
    const candidatePaths: string[] = [];

    if (typeof settings?.local_file === 'string' && settings.local_file) {
      candidatePaths.push(settings.local_file);
    }
    if (typeof settings?.file === 'string' && settings.file) {
      candidatePaths.push(settings.file);
    }
    if (typeof settings?.input === 'string' && settings.input) {
      candidatePaths.push(settings.input);
    }
    if (typeof settings?.playlist_selected_file === 'string' && settings.playlist_selected_file) {
      candidatePaths.push(settings.playlist_selected_file);
    }

    if (Array.isArray(settings?.playlist)) {
      for (const entry of settings.playlist) {
        if (entry && typeof entry.value === 'string' && entry.value) {
          candidatePaths.push(entry.value);
        }
      }
    }

    return [...new Set(candidatePaths)];
  }

  async detectInputDuration(inputName: string): Promise<{ duration: number | null; kind: string; path: string | null }> {
    const settingsData = await this.getInputSettingsSafe(inputName) as any;
    const kind = settingsData.inputKind || settingsData.kind || '';
    const settings = settingsData.inputSettings || {};

    if (!this.MEDIA_KINDS.has(kind)) {
      return {
        duration: null,
        kind,
        path: null
      };
    }

    const candidatePaths = this.extractCandidatePaths(settings);
    const mainPath = candidatePaths[0] || null;
    let finalDuration: number | null = null;

    try {
      const media = await this.obs.call('GetMediaInputStatus', { inputName });
      const mediaDuration = Number(media.mediaDuration || 0);

      if (mediaDuration > 0) {
        finalDuration = Math.ceil(mediaDuration / 1000);
      }
    } catch (_) {}

    // The "Wake-Up" Trick: OBS hides local durations if "Close when inactive" is checked
    // and the source hasn't played yet. Since browsers block file://, we MUST wake OBS up to read it.
    if (!finalDuration) {
      try {
        let wasMuted = true;
        try {
          const muteInfo = await this.obs.call('GetInputMute', { inputName });
          wasMuted = muteInfo.inputMuted;
          // Temporarily mute to prevent blipping audio
          if (!wasMuted) await this.obs.call('SetInputMute', { inputName, inputMuted: true });
        } catch(e) {}

        if (kind === 'ffmpeg_source' || kind === 'media_source') {
            const originalVal = settings.close_when_inactive;
            await this.obs.call('SetInputSettings', { inputName, inputSettings: { close_when_inactive: false } });
            await new Promise(r => setTimeout(r, 600)); // wait for OBS to load into memory
            const res = await this.obs.call('GetMediaInputStatus', { inputName });
            if (res.mediaDuration && res.mediaDuration > 0) {
                finalDuration = Math.ceil(res.mediaDuration / 1000);
            }
            // Put it back
            await this.obs.call('SetInputSettings', { inputName, inputSettings: { close_when_inactive: originalVal ?? true } });
        } else if (kind.includes('vlc')) {
            const originalVal = settings.playback_behavior;
            await this.obs.call('SetInputSettings', { inputName, inputSettings: { playback_behavior: 'always_play' } });
            await new Promise(r => setTimeout(r, 600));
            const res = await this.obs.call('GetMediaInputStatus', { inputName });
            if (res.mediaDuration && res.mediaDuration > 0) {
                finalDuration = Math.ceil(res.mediaDuration / 1000);
            }
            await this.obs.call('SetInputSettings', { inputName, inputSettings: { playback_behavior: originalVal ?? 'stop_restart' } });
        }

        try {
          // Restore original audio state
          if (!wasMuted) await this.obs.call('SetInputMute', { inputName, inputMuted: false });
        } catch(e) {}

      } catch (e) {
        console.warn(`[OBS] Wake-up trick failed for ${inputName}`, e);
      }
    }

    // Fallback using video HTML trick (only works if http:// or relaxed CORS)
    if (!finalDuration) {
      for (const pathValue of candidatePaths) {
        const seconds = await this.detectDurationFromFilePath(pathValue);
        if (seconds && seconds > 0) {
          finalDuration = seconds;
          break;
        }
      }
    }

    // Always return 0 instead of null if it IS a media source
    // This prevents the system from rejecting it entirely and showing "NO MEDIA"
    return {
      duration: finalDuration || 0,
      kind,
      path: mainPath
    };
  }

  async getSceneMediaInfo(sceneName: string, forceRefresh = false, depth = 0, checkedScenes = new Set<string>()) {
    if (!forceRefresh && this.sceneInfoCache[sceneName]) {
      return this.sceneInfoCache[sceneName];
    }

    // Prevent infinite loops and too much recursion
    if (depth > 5 || checkedScenes.has(sceneName)) {
      return { duration: 0, path: '', kind: '', sourceName: '', usedFallback: false };
    }
    checkedScenes.add(sceneName);

    const info = {
      duration: 0,
      path: '',
      kind: '',
      sourceName: '',
      usedFallback: false,
      resolvedFromSubscene: false
    };

    try {
      let sceneItems: any[] = [];
      try {
        const response = await this.obs.call('GetSceneItemList', { sceneName });
        sceneItems = response.sceneItems as any[];
      } catch (e) {
        // If it fails, try treating it as a Group
        const response = await this.obs.call('GetGroupSceneItemList', { sceneName });
        sceneItems = response.sceneItems as any[];
      }

      let best: any = null;

      for (const item of sceneItems || []) {
        const sourceName = item.sourceName || (item as any).inputName;
        const sourceType = (item as any).sourceType || (item as any).inputKind;
        const isGroup = (item as any).isGroup === true;
        
        if (!sourceName) continue;

        let result: { duration: number | null, path?: string, kind?: string, isSubscene?: boolean } = { duration: null };

        // If it's a nested scene or a group
        if (sourceType === 'OBS_SOURCE_TYPE_SCENE' || sourceType === 'scene' || isGroup) {
           const subsceneInfo = await this.getSceneMediaInfo(sourceName, forceRefresh, depth + 1, checkedScenes);
           result = {
             duration: subsceneInfo.duration,
             path: subsceneInfo.path,
             kind: 'scene',
             isSubscene: true
           };
        } else {
           // Standard input detection
           const inputResult = await this.detectInputDuration(sourceName);
           // Not a media source at all if duration is literally null (not 0) and path is null
           if (inputResult.duration === null && !inputResult.path) continue;
           
           result = {
             duration: inputResult.duration || 0,
             path: inputResult.path || '',
             kind: inputResult.kind,
             isSubscene: false
           };
        }

        const candidate = {
          duration: result.duration || 0,
          path: result.path || '',
          kind: result.kind || '',
          sourceName,
          isSubscene: result.isSubscene
        };

        if (!best) {
          best = candidate;
        } else if (candidate.duration > best.duration) {
          best = candidate;
        } else if (candidate.duration === best.duration && candidate.path && !best.path) {
          best = candidate; // Prefer one with a real path if durations are a tie
        }
      }

      if (best) {
        info.duration = best.duration;
        info.path = best.path;
        info.kind = best.kind;
        info.sourceName = best.sourceName;
        info.resolvedFromSubscene = best.isSubscene || false;
      }
    } catch (err) {
      console.warn('Erro ao analisar cena/grupo:', sceneName, err);
    }

    // Only cache if we aren't in a sub-search
    if (depth === 0) {
      this.sceneInfoCache[sceneName] = info;
    }
    return info;
  }

  async detectSceneDuration(sceneName: string, forceRefresh = false) {
    if (!forceRefresh && this.mediaCache[sceneName]) {
      return this.mediaCache[sceneName];
    }

    const info = await this.getSceneMediaInfo(sceneName, forceRefresh);
    const finalSeconds = Number(info.duration || 0);

    this.mediaCache[sceneName] = finalSeconds;
    return finalSeconds;
  }

  async resolvePrimaryMediaForScene(sceneName: string, forceRefresh = false): Promise<SceneDurationInfo> {
    const info = await this.getSceneMediaInfo(sceneName, forceRefresh);
    
    // We only identify as "NO MEDIA" if sourceName and path are strictly blank/null
    let sourceLabel = info.sourceName;
    if (!sourceLabel && info.path) {
      sourceLabel = info.path.split(/[\\/]/).pop() || null;
    }
    
    return {
      sceneName,
      mediaSourceName: sourceLabel || 'Media',
      mediaInputKind: info.kind || null,
      mediaDurationMs: (info.duration || 0) * 1000,
      resolvedFromSubscene: info.resolvedFromSubscene || false, 
      path: [sceneName],
      error: null
    };
  }

  async getMediaDurationRecursive(sceneName: string): Promise<{ duration: number; isVideo: boolean }> {
    const duration = await this.detectSceneDuration(sceneName);
    return {
      duration: duration * 1000,
      isVideo: duration > 30 // or check info.kind
    };
  }

  async disconnect() {
    await this.obs.disconnect();
  }

  async getScenes() {
    const { scenes } = await this.obs.call('GetSceneList');
    return scenes.map(s => ({ name: s.sceneName as string, index: s.sceneIndex as number }));
  }

  async getSceneItems(sceneName: string) {
    const { sceneItems } = await this.obs.call('GetSceneItemList', { sceneName });
    return sceneItems;
  }

  async getInputSettings(inputName: string) {
    try {
      const { inputSettings } = await this.obs.call('GetInputSettings', { inputName });
      return inputSettings;
    } catch (e) {
      return {};
    }
  }

  async getMediaStatus(sourceName: string): Promise<MediaStatus> {
    try {
      const status = await this.obs.call('GetMediaInputStatus', { inputName: sourceName });
      console.log(`OBS: Media status for ${sourceName}:`, status);
      return {
        mediaDuration: status.mediaDuration as number || 0,
        mediaCursor: status.mediaCursor as number || 0
      };
    } catch (e) {
      console.warn(`OBS: Could not get media status for ${sourceName}:`, e);
      return { mediaDuration: 0, mediaCursor: 0 };
    }
  }

  async getCurrentProgramScene() {
    try {
      const { currentProgramSceneName } = await this.obs.call('GetCurrentProgramScene');
      return currentProgramSceneName as string;
    } catch (e) {
      return null;
    }
  }

  async switchScene(sceneName: string) {
    await this.obs.call('SetCurrentProgramScene', { sceneName });
  }

  async findMediaSourceRecursive(sceneName: string): Promise<string | null> {
    try {
      const info = await this.getSceneMediaInfo(sceneName);
      if (info.sourceName && info.duration > 0) {
        // If it was found in a subscene, we might need to drill down or just returned the discovered sourceName
        // getSceneMediaInfo returns the nested sourceName directly in info.sourceName
        return info.sourceName;
      }
    } catch (e) {
      console.warn(`[OBS] Error finding media source in scene ${sceneName}:`, e);
    }
    return null;
  }

  async pauseMedia(sourceName: string) {
    try {
      await (this.obs.call as any)('TriggerMediaInputAction', { 
        inputName: sourceName, 
        mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PAUSE' 
      });
    } catch (e) {
      console.warn(`[OBS] Failed to pause media ${sourceName}:`, e);
    }
  }

  async resumeMedia(sourceName: string) {
    try {
      await (this.obs.call as any)('TriggerMediaInputAction', { 
        inputName: sourceName, 
        mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PLAY' 
      });
    } catch (e) {
      console.warn(`[OBS] Failed to resume media ${sourceName}:`, e);
    }
  }

  async setMediaCursor(sourceName: string, cursor: number) {
    const maxRetries = 5;
    let attempt = 0;

    const execute = async () => {
      try {
        await this.obs.call('SetMediaInputCursor', { 
          inputName: sourceName, 
          mediaCursor: Math.max(0, Math.floor(cursor)) 
        });
        return true;
      } catch (e: any) {
        // Log to help debug
        console.log(`[OBS] Attempt ${attempt + 1}: Failed to set cursor for ${sourceName}. Error: ${e.message}`);
        
        // Error code 600 or specific message indicates the source is not ready
        if (e.message?.includes('playing or paused') || e.code === 600 || e.message?.includes('not active')) {
          if (attempt < maxRetries) {
            attempt++;
            await new Promise(r => setTimeout(r, 300 * attempt));
            return execute();
          }
        }
        console.warn(`[OBS] Failed to set media cursor for ${sourceName} after ${attempt} attempts:`, e.message);
        return false;
      }
    };

    return execute();
  }

  async startStream() {
    await this.obs.call('StartStream');
  }

  async stopStream() {
    await this.obs.call('StopStream');
  }

  async startRecord() {
    await this.obs.call('StartRecord');
  }

  async stopRecord() {
    await this.obs.call('StopRecord');
  }

  async toggleStudioMode() {
    // Check current status and toggle
    const { studioModeEnabled } = await this.obs.call('GetStudioModeEnabled');
    await this.obs.call('SetStudioModeEnabled', { studioModeEnabled: !studioModeEnabled });
  }

  async getSourceScreenshot(sourceName: string) {
    try {
      const { imageData } = await this.obs.call('GetSourceScreenshot', {
        sourceName,
        imageFormat: 'jpg',
        imageWidth: 960,
        imageHeight: 540,
        imageCompressionQuality: 80
      });
      return imageData;
    } catch (e) {
      return null;
    }
  }

  on(event: string, callback: (data: any) => void) {
    this.obs.on(event as any, callback);
  }
}

export const obsService = new OBSService();
