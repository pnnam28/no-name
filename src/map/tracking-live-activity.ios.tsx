import { Image as RNImage } from 'react-native';
import { Directory, File } from 'expo-file-system';
import {
  createLiveActivity,
  widgetsDirectory,
  type LiveActivity,
  type LiveActivityEnvironment,
} from 'expo-widgets';
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  aspectRatio,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  padding,
  resizable,
} from '@expo/ui/swift-ui/modifiers';
import type { SFSymbol } from 'sf-symbols-typescript';
import type { PredictedMotionState } from './track-filter';
import type {
  LiveActivityResult,
  LiveActivitySource,
  TrackingLiveActivityProps,
} from './tracking-live-activity.types';

export type { LiveActivityResult, LiveActivitySource, TrackingLiveActivityProps };

const activity_name = 'TripTrackingLiveActivity';
const stale_window_ms = 5 * 60_000;

const island_clay_icons: Record<PredictedMotionState, number> = {
  walking: require('../../assets/images/clay/island/walking.png'),
  cycling: require('../../assets/images/clay/island/cycling.png'),
  driving: require('../../assets/images/clay/island/driving.png'),
  flying: require('../../assets/images/clay/island/flying.png'),
  stationary: require('../../assets/images/clay/island/stationary.png'),
  searching: require('../../assets/images/clay/island/searching.png'),
  off: require('../../assets/images/clay/island/off.png'),
};

const icon_uri_cache = new Map<PredictedMotionState, string>();

async function resolveSharedClayIconUri(state: PredictedMotionState): Promise<string | undefined> {
  const cached = icon_uri_cache.get(state);
  if (cached) return cached;
  if (!widgetsDirectory) return undefined;

  const asset = island_clay_icons[state];
  if (!asset) return undefined;

  try {
    const resolved = RNImage.resolveAssetSource(asset);
    const src_uri = resolved?.uri;
    if (!src_uri) return undefined;

    const dir = new Directory(widgetsDirectory);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    const target = new File(dir, `island-v1-${state}.png`);
    if (target.exists && target.size > 0) {
      icon_uri_cache.set(state, target.uri);
      return target.uri;
    }

    if (/^https?:\/\//i.test(src_uri)) {
      const downloaded = await File.downloadFileAsync(src_uri, target, { idempotent: true });
      if (downloaded.exists && downloaded.size > 0) {
        icon_uri_cache.set(state, downloaded.uri);
        return downloaded.uri;
      }
      return undefined;
    }

    await new File(src_uri).copy(target);
    if (target.exists && target.size > 0) {
      icon_uri_cache.set(state, target.uri);
      return target.uri;
    }
  } catch (error) {
    if (__DEV__) {
      console.warn('[LiveActivity] Could not copy clay icon:', state, error);
    }
  }
  return undefined;
}

function TripTrackingLiveActivityLayout(
  props: TrackingLiveActivityProps,
  _environment: LiveActivityEnvironment,
) {
  'widget';

  const symbol = (props.symbol_name || 'location.circle') as SFSymbol;
  const accent = props.accent_hex || '#E68A62';
  const icon_uri = props.icon_uri;
  const count_label = `${props.points_count} ${props.points_count === 1 ? 'pt' : 'pts'}`;

  return {
    banner: (
      <HStack
        alignment="center"
        spacing={12}
        modifiers={[
          padding({ horizontal: 16, vertical: 14 }),
          activityBackgroundTint('#26221E'),
        ]}
      >
        {icon_uri ? (
          <Image
            uiImage={icon_uri}
            modifiers={[resizable(), aspectRatio({ contentMode: 'fit' }), frame({ width: 34, height: 34 })]}
          />
        ) : (
          <Image systemName={symbol} size={28} color={accent} />
        )}
        <VStack alignment="leading" spacing={2}>
          <Text
            modifiers={[
              font({ size: 15, weight: 'bold', design: 'rounded' }),
              foregroundStyle('#FAF5EE'),
              lineLimit(1),
            ]}
          >
            {props.trip_name}
          </Text>
          <Text
            modifiers={[
              font({ size: 12, weight: 'medium' }),
              foregroundStyle('#C5B9AB'),
              lineLimit(1),
            ]}
          >
            {`${props.state_label} · Accuracy ${props.accuracy_text}`}
          </Text>
        </VStack>
        <Spacer />
        <VStack alignment="trailing" spacing={1}>
          <Text
            modifiers={[
              font({ size: 16, weight: 'bold', design: 'rounded' }),
              foregroundStyle(accent),
              monospacedDigit(),
            ]}
          >
            {String(props.points_count)}
          </Text>
          <Text
            modifiers={[
              font({ size: 10, weight: 'semibold' }),
              foregroundStyle('#B0A396'),
            ]}
          >
            {props.points_count === 1 ? 'point' : 'points'}
          </Text>
        </VStack>
      </HStack>
    ),
    compactLeading: icon_uri ? (
      <Image
        uiImage={icon_uri}
        modifiers={[resizable(), aspectRatio({ contentMode: 'fit' }), frame({ width: 18, height: 18 })]}
      />
    ) : (
      <Image systemName={symbol} size={15} color={accent} />
    ),
    compactTrailing: (
      <Text
        modifiers={[
          font({ size: 12, weight: 'semibold', design: 'rounded' }),
          foregroundStyle('#FAF5EE'),
          monospacedDigit(),
        ]}
      >
        {props.accuracy_text === '—' ? 'GPS' : props.accuracy_text}
      </Text>
    ),
    minimal: icon_uri ? (
      <Image
        uiImage={icon_uri}
        modifiers={[resizable(), aspectRatio({ contentMode: 'fit' }), frame({ width: 16, height: 16 })]}
      />
    ) : (
      <Image systemName={symbol} size={14} color={accent} />
    ),
    expandedLeading: (
      <HStack alignment="center" spacing={6}>
        {icon_uri ? (
          <Image
            uiImage={icon_uri}
            modifiers={[resizable(), aspectRatio({ contentMode: 'fit' }), frame({ width: 22, height: 22 })]}
          />
        ) : (
          <Image systemName={symbol} size={18} color={accent} />
        )}
        <Text
          modifiers={[
            font({ size: 13, weight: 'bold', design: 'rounded' }),
            foregroundStyle('#FAF5EE'),
            lineLimit(1),
          ]}
        >
          {props.state_label}
        </Text>
      </HStack>
    ),
    expandedTrailing: (
      <Text
        modifiers={[
          font({ size: 13, weight: 'bold', design: 'rounded' }),
          foregroundStyle(accent),
          monospacedDigit(),
        ]}
      >
        {props.accuracy_text}
      </Text>
    ),
    expandedCenter: (
      <Text
        modifiers={[
          font({ size: 14, weight: 'bold', design: 'rounded' }),
          foregroundStyle('#FAF5EE'),
          lineLimit(1),
        ]}
      >
        {props.trip_name}
      </Text>
    ),
    expandedBottom: (
      <HStack alignment="center" spacing={8} modifiers={[padding({ horizontal: 8, top: 4 })]}>
        <Text
          modifiers={[
            font({ size: 12, weight: 'medium' }),
            foregroundStyle('#C5B9AB'),
            monospacedDigit(),
          ]}
        >
          {`${count_label} recorded`}
        </Text>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 12, weight: 'semibold' }),
            foregroundStyle(accent),
          ]}
        >
          Live tracking
        </Text>
      </HStack>
    ),
  };
}

let activity_factory: ReturnType<typeof createLiveActivity<TrackingLiveActivityProps>> | null | undefined;
let last_factory_error = '';
let current_activity: LiveActivity<TrackingLiveActivityProps> | null = null;
let last_payload_key = '';
let test_override_active = false;

export function setLiveActivityTestOverride(active: boolean): void {
  test_override_active = active;
  if (!active) {
    last_payload_key = '';
  }
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

function getFactory() {
  if (activity_factory !== undefined) return activity_factory;
  try {
    activity_factory = createLiveActivity<TrackingLiveActivityProps>(
      activity_name,
      TripTrackingLiveActivityLayout,
    );
    last_factory_error = '';
    if (__DEV__) {
      console.log('[LiveActivity] Factory created for', activity_name);
    }
  } catch (error) {
    last_factory_error = formatErrorMessage(error);
    if (__DEV__) {
      console.warn('[LiveActivity] Unavailable (rebuild dev client to activate):', error);
    }
    activity_factory = null;
  }
  return activity_factory;
}

export async function startOrUpdateTrackingLiveActivity(
  props: TrackingLiveActivityProps,
  source: LiveActivitySource = 'tracking',
): Promise<LiveActivityResult> {
  if (source === 'tracking' && test_override_active) {
    return { ok: true, status: 'skipped', id: current_activity?.getId() };
  }

  const factory = getFactory();
  if (!factory) {
    return {
      ok: false,
      status: 'unavailable',
      message: last_factory_error || 'ExpoWidgets native module unavailable.',
    };
  }

  const icon_uri = props.icon_uri ?? (await resolveSharedClayIconUri(props.state));
  const resolved_props: TrackingLiveActivityProps = icon_uri ? { ...props, icon_uri } : props;

  const payload_key = `${resolved_props.trip_name}|${resolved_props.state}|${resolved_props.accuracy_text}|${resolved_props.points_count}|${resolved_props.icon_uri ?? ''}`;
  if (payload_key === last_payload_key && current_activity) {
    return {
      ok: true,
      status: 'skipped',
      id: current_activity.getId(),
    };
  }
  last_payload_key = payload_key;

  const stale_date = new Date(Date.now() + stale_window_ms);

  try {
    if (!current_activity) {
      const existing = factory.getInstances();
      current_activity = existing[0] ?? null;
    }

    if (current_activity) {
      await current_activity.update(resolved_props, stale_date);
      const id = current_activity.getId();
      if (__DEV__) {
        console.log('[LiveActivity] Updated', id, resolved_props.state, resolved_props.accuracy_text, resolved_props.points_count, icon_uri ? 'clay' : 'symbol');
      }
      return { ok: true, status: 'updated', id };
    }

    current_activity = factory.start(resolved_props, 'noname://', stale_date);
    const id = current_activity.getId();
    if (__DEV__) {
      console.log('[LiveActivity] Started', id, resolved_props.state, resolved_props.accuracy_text, resolved_props.points_count, icon_uri ? 'clay' : 'symbol');
    }
    return { ok: true, status: 'started', id };
  } catch (error) {
    current_activity = null;
    last_payload_key = '';
    const message = formatErrorMessage(error);
    if (__DEV__) {
      console.warn('[LiveActivity] Could not update:', error);
    }
    return { ok: false, status: 'error', message };
  }
}

export async function endTrackingLiveActivity(): Promise<void> {
  const factory = getFactory();
  last_payload_key = '';
  if (!factory) {
    current_activity = null;
    return;
  }

  try {
    const targets: LiveActivity<TrackingLiveActivityProps>[] = [];
    if (current_activity) {
      targets.push(current_activity);
    }
    for (const instance of factory.getInstances()) {
      if (!targets.some((t) => t.getId() === instance.getId())) {
        targets.push(instance);
      }
    }
    for (const instance of targets) {
      await instance.end('immediate');
    }
    if (__DEV__) {
      console.log('[LiveActivity] Ended', targets.length, 'instance(s)');
    }
  } catch (error) {
    if (__DEV__) {
      console.warn('[LiveActivity] Could not end:', error);
    }
  } finally {
    current_activity = null;
  }
}
