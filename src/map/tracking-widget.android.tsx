import { Box, Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxSize,
  fillMaxWidth,
  height,
  openURL,
  padding,
  paddingAll,
  size,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type Widget, type WidgetEnvironment } from 'expo-widgets';
import type { TripTrackingWidgetProps } from './tracking-widget.types';

export type { TripTrackingWidgetProps };

const widget_name = 'TripTrackingWidget';

const initial_widget_props: TripTrackingWidgetProps = {
  trip_name: 'No active trip',
  state_label: 'Paused',
  accuracy_text: '—',
  points_count: 0,
  accent_hex: '#9A8F85',
  tracking_enabled: false,
};

function TripTrackingWidgetLayout(
  props: TripTrackingWidgetProps,
  _environment: WidgetEnvironment,
) {
  'widget';

  const trip_name = props.trip_name || 'No active trip';
  const state_label = props.state_label || 'Paused';
  const accuracy_text = props.accuracy_text || '—';
  const points_count = typeof props.points_count === 'number' ? props.points_count : 0;
  const accent = props.accent_hex || '#E68A62';
  const status_text = props.tracking_enabled ? 'Live tracking' : 'Paused';
  const points_label = `${points_count} ${points_count === 1 ? 'point' : 'points'}`;
  const detail_text =
    accuracy_text === '—' ? points_label : `${points_label} · ${accuracy_text}`;

  return (
    <Box
      contentAlignment="centerStart"
      modifiers={[
        fillMaxSize(),
        cornerRadius(22),
        background('#26221E'),
        paddingAll(14),
        openURL('noname://'),
      ]}
    >
      <Column
        verticalArrangement="center"
        modifiers={[fillMaxWidth()]}
      >
        <Row verticalAlignment="center" modifiers={[fillMaxWidth()]}>
          <Box
            modifiers={[
              size(10, 10),
              cornerRadius(5),
              background(accent),
            ]}
          />
          <Spacer modifiers={[width(7)]} />
          <Text
            color={accent}
            maxLines={1}
            style={{ fontSize: 12, fontWeight: 'bold' }}
          >
            {state_label}
          </Text>
          <Spacer modifiers={[width(8)]} />
          <Text
            color="#B0A396"
            maxLines={1}
            style={{ fontSize: 11, fontWeight: 'normal' }}
          >
            {status_text}
          </Text>
        </Row>

        <Spacer modifiers={[height(6)]} />

        <Text
          color="#FAF5EE"
          maxLines={1}
          style={{ fontSize: 17, fontWeight: 'bold' }}
        >
          {trip_name}
        </Text>

        <Spacer modifiers={[height(5)]} />

        <Row
          verticalAlignment="center"
          modifiers={[
            cornerRadius(12),
            background('#352F29'),
            padding(10, 5, 10, 5),
          ]}
        >
          <Text
            color="#E5D9CC"
            maxLines={1}
            style={{ fontSize: 12, fontWeight: 'bold' }}
          >
            {detail_text}
          </Text>
        </Row>
      </Column>
    </Box>
  );
}

let tracking_widget: Widget<TripTrackingWidgetProps> | null = null;
let last_widget_key = '';

try {
  tracking_widget = createWidget<TripTrackingWidgetProps>(
    widget_name,
    TripTrackingWidgetLayout,
    initial_widget_props,
  );
} catch (error) {
  if (__DEV__) {
    console.warn('[AndroidWidget] Unavailable (rebuild Android dev client):', error);
  }
}

export function updateTripTrackingWidget(props: TripTrackingWidgetProps): void {
  if (!tracking_widget) return;

  const next_key = `${props.trip_name}|${props.state_label}|${props.accuracy_text}|${props.points_count}|${props.tracking_enabled}`;
  if (next_key === last_widget_key) {
    return;
  }
  last_widget_key = next_key;

  try {
    tracking_widget.updateSnapshot(props);
  } catch (error) {
    last_widget_key = '';
    if (__DEV__) {
      console.warn('[AndroidWidget] Could not update snapshot:', error);
    }
  }
}
