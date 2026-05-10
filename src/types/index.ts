/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface OBSSendingMetadata {
  mediaDuration: number;
  mediaCursor: number;
}

export interface OBSScene {
  name: string;
  index: number;
}

export interface OBSSceneItem {
  id: number;
  name: string;
  type: string;
}

export interface MediaStatus {
  mediaDuration: number; // in milliseconds
  mediaCursor: number;   // in milliseconds
}

export type TimelineItemType = 'PROGRAM' | 'BREAK';

export interface SceneDurationInfo {
  sceneName: string;
  mediaSourceName: string | null;
  mediaInputKind: string | null;
  mediaDurationMs: number | null;
  mediaCursorMs?: number | null;
  mediaState?: string | null;
  resolvedFromSubscene: boolean;
  path: string[];
  error?: string | null;
}

export interface TimelineItem {
  id: string;
  sceneName: string;
  duration: number; // in milliseconds
  type: TimelineItemType;
  startTime?: number; 
  mediaOffsetMs?: number; // Starting point within the media source
  mediaInfo?: SceneDurationInfo; // Metadata for the primary media
}

export interface SchedulerState {
  isActive: boolean;
  startTime: number | null;
  playbackStartTime: number | null;
  currentItemId: string | null;
  pausedItemId: string | null;
  pausedCursor: number | null;
  isBreakActive: boolean;
  activeBreakId: string | null;
  breakStartedAt: number | null;
  currentTime: number;
}

export interface OBSConnectionStatus {
  connected: boolean;
  host: string;
  port: string;
  authenticated: boolean;
  error: string | null;
}
