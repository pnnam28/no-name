import type { RouteLineStyle } from './route-line-style';
import type { PredictedMotionState } from './track-filter';

export interface MapMemoryPoint {
  id: string;
  latitude: number;
  longitude: number;
  captured_at?: string | null;
  note?: string | null;
  uri?: string | null;
  is_video?: boolean;
  cache_key?: string | null;
  is_track_point?: boolean;
}

export interface RouteLegIcon {
  key: string;
  latitude: number;
  longitude: number;
  icon: string;
  color: string;
  label: string;
}

export interface MapViewportProps {
  onError: () => void; onReady: () => void;
  three_d_enabled?: boolean;
  recenter_key?: number; avatar_uri?: string | null; name?: string;
  demo_progress?: number | null; cinematic?: boolean; onProfile?: () => void;
  onLocationStatus?: (message: string) => void;
  trip_memories?: MapMemoryPoint[];
  onMemoryPress?: (memory_id: string) => void;
  route_line_style?: Partial<RouteLineStyle>;
  route_replay_key?: number;
  tracked_coordinates?: [number, number][];
  route_leg_icons?: RouteLegIcon[];
  predicted_state?: PredictedMotionState;
}
