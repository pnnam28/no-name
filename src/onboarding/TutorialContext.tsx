import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { router } from 'expo-router';
import { useProfile } from '@/profile/ProfileProvider';
import { listPowerSyncTrips } from '@/powersync/trips';
import {
  hasCompletedFirstTripTutorial,
  hasCompletedMapToolsTutorial,
  hasCompletedTutorial,
  markFirstTripTutorialCompleted,
  markMapToolsTutorialCompleted,
  markTutorialCompleted,
} from '@/powersync/user-references';

export type TourKind = 'onboarding' | 'first_trip' | 'map_tools';

export type TourTarget =
  | 'tab_map'
  | 'tab_camera'
  | 'tab_trips'
  | 'trips_new_button'
  | 'camera_shutter'
  | 'map_trip_bar'
  | 'trips_first_card'
  | 'trip_detail_summary'
  | 'trip_detail_add_memory'
  | 'map_record_button'
  | 'map_3d_button'
  | 'map_tools_button'
  | 'tools_summary_button'
  | 'tools_tracking_button'
  | 'tools_route_line_button'
  | 'tools_map_style_button'
  | 'tools_theme_button';

export type TourCardPosition =
  | 'top'
  | 'middle'
  | 'bottom_above_bar'
  | 'above_footer'
  | 'above_trip_bar';

export interface TourStep {
  id: string;
  route: '/(main)/(tabs)' | '/(main)/(tabs)/camera' | '/(main)/(tabs)/trips' | '/(main)/trip/[id]';
  kicker: string;
  title: string;
  body: string;
  clay: 'map' | 'camera' | 'journal';
  target: TourTarget;
  card_position: TourCardPosition;
  action_label?: string;
}

export const tour_steps: TourStep[] = [
  {
    id: 'tab_map',
    route: '/(main)/(tabs)',
    kicker: 'Bottom tab 1 of 3',
    title: 'Map tab',
    body: 'See your live location, directional route arrows, and pinned memories. The status pill shows your motion state.',
    clay: 'map',
    target: 'tab_map',
    card_position: 'bottom_above_bar',
  },
  {
    id: 'tab_camera',
    route: '/(main)/(tabs)',
    kicker: 'Bottom tab 2 of 3',
    title: 'Camera tab',
    body: 'Jump straight into the camera to capture a photo or 15-second video clip.',
    clay: 'camera',
    target: 'tab_camera',
    card_position: 'bottom_above_bar',
  },
  {
    id: 'tab_trips',
    route: '/(main)/(tabs)',
    kicker: 'Bottom tab 3 of 3',
    title: 'Trips tab',
    body: 'Browse all of your trips, covers, dates, and saved memories in one list.',
    clay: 'journal',
    target: 'tab_trips',
    card_position: 'bottom_above_bar',
  },
  {
    id: 'create_trip',
    route: '/(main)/(tabs)/trips',
    kicker: 'Create a trip',
    title: 'Tap + New to start',
    body: 'Give your trip a name, optional dates, and a cover photo. It saves offline first.',
    clay: 'journal',
    target: 'trips_new_button',
    card_position: 'middle',
  },
  {
    id: 'take_photo',
    route: '/(main)/(tabs)/camera',
    kicker: 'Take a picture',
    title: 'Tap the shutter',
    body: 'Pick Photo or Video (15s), snap a moment, and save it right to your active trip.',
    clay: 'camera',
    target: 'camera_shutter',
    card_position: 'top',
  },
  {
    id: 'current_trip',
    route: '/(main)/(tabs)',
    kicker: 'Current trip',
    title: 'Slide the trip bar',
    body: 'Drag up on the bar to see all trips and switch what shows on the map. Slide down to tuck it away.',
    clay: 'map',
    target: 'map_trip_bar',
    card_position: 'top',
  },
  {
    id: 'trip_content',
    route: '/(main)/(tabs)/trips',
    kicker: 'See trip memories',
    title: 'Open any trip card',
    body: 'Tap a trip to view photos in a 2-column grid, replay your route in 3D, or edit details at the top right.',
    clay: 'journal',
    target: 'trips_first_card',
    card_position: 'bottom_above_bar',
    action_label: 'Finish tour',
  },
];

export const first_trip_tour_steps: TourStep[] = [
  {
    id: 'first_trip_summary',
    route: '/(main)/trip/[id]',
    kicker: 'Summary',
    title: 'Check your trip summary',
    body: 'Tap Trip summary anytime to see distance, duration, travel legs, mapped pins, and memory counts.',
    clay: 'journal',
    target: 'trip_detail_summary',
    card_position: 'middle',
  },
  {
    id: 'first_trip_add_memory',
    route: '/(main)/trip/[id]',
    kicker: 'Add memory',
    title: 'Add photos, videos, or notes',
    body: 'Use the Photo library / Camera toggle to add a memory. GPS fills in the place name automatically and extends your trip end time if needed.',
    clay: 'journal',
    target: 'trip_detail_add_memory',
    card_position: 'above_footer',
  },
  {
    id: 'first_trip_camera',
    route: '/(main)/(tabs)/camera',
    kicker: 'Camera',
    title: 'Capture moments & stickers',
    body: 'Toggle Photo or Video (15s), drag Instant stickers into place, pinch or tap − / + to zoom up to 2×, and tag a note plus GPS pin.',
    clay: 'camera',
    target: 'camera_shutter',
    card_position: 'top',
  },
  {
    id: 'first_trip_tracking',
    route: '/(main)/(tabs)',
    kicker: 'Live tracking',
    title: 'Record your route',
    body: 'Tap Record on the trip bar for adaptive GPS tracking. It sleeps automatically when you stop, wakes when you move, and you can tune Low, Balanced, or High accuracy in Profile → GPS settings.',
    clay: 'map',
    target: 'map_record_button',
    card_position: 'top',
  },
  {
    id: 'first_trip_3d',
    route: '/(main)/(tabs)',
    kicker: '3D view',
    title: 'Switch to 3D terrain',
    body: 'Tap 3D to tilt into elevated terrain. Once a trip has 2+ mapped points, you can also replay your route in 3D.',
    clay: 'map',
    target: 'map_3d_button',
    card_position: 'above_trip_bar',
  },
  {
    id: 'first_trip_tools',
    route: '/(main)/(tabs)',
    kicker: 'Tools & summary',
    title: 'More map controls',
    body: 'Open Tools for Trip summary (∑), adaptive GPS tracking (●), Route line style (〰), Map style (Auto/Light/Dark/Satellite), and app theme.',
    clay: 'map',
    target: 'map_tools_button',
    card_position: 'above_trip_bar',
    action_label: 'Got it!',
  },
];

export const map_tools_tour_steps: TourStep[] = [
  {
    id: 'tools_summary',
    route: '/(main)/(tabs)',
    kicker: 'Tool · Summary',
    title: 'Trip summary (∑)',
    body: 'See distance, duration, travel legs, mapped pins, and memory counts for the trip on your map.',
    clay: 'journal',
    target: 'tools_summary_button',
    card_position: 'bottom_above_bar',
  },
  {
    id: 'tools_tracking',
    route: '/(main)/(tabs)',
    kicker: 'Tool · Tracking',
    title: 'Location tracking (●)',
    body: 'Turn adaptive GPS tracking on or off, pick Low (~1 km), Balanced (~100 m), or High (~10 m) accuracy, or open GPS settings to customize geofence radius and mode intervals.',
    clay: 'map',
    target: 'tools_tracking_button',
    card_position: 'bottom_above_bar',
  },
  {
    id: 'tools_route_line',
    route: '/(main)/(tabs)',
    kicker: 'Tool · Route line',
    title: 'Customize your line (〰)',
    body: 'Change route color, width, and opacity, toggle solid or dashed lines, or replay the line animation.',
    clay: 'map',
    target: 'tools_route_line_button',
    card_position: 'bottom_above_bar',
  },
  {
    id: 'tools_map_style',
    route: '/(main)/(tabs)',
    kicker: 'Tool · Map style',
    title: 'Switch map style (Map)',
    body: 'Pick Auto, Light, Dark, or Satellite maps anytime — your choice is saved automatically.',
    clay: 'map',
    target: 'tools_map_style_button',
    card_position: 'bottom_above_bar',
  },
  {
    id: 'tools_theme',
    route: '/(main)/(tabs)',
    kicker: 'Tool · Theme',
    title: 'Light & Dark mode',
    body: 'Switch the whole app between warm Light and cozy Dark mode anytime right from the map.',
    clay: 'camera',
    target: 'tools_theme_button',
    card_position: 'bottom_above_bar',
    action_label: 'Got it!',
  },
];

interface TutorialContextValue {
  is_active: boolean;
  is_saving: boolean;
  active_tour: TourKind;
  step_index: number;
  current_step: TourStep | null;
  total_steps: number;
  map_tools_open_signal: number;
  startTutorial: () => void;
  startFirstTripTutorial: (trip_id?: string | null) => Promise<void>;
  maybeStartFirstTripTutorial: (trip_id: string) => Promise<void>;
  startMapToolsTutorial: (has_displayed_trip?: boolean) => Promise<void>;
  maybeStartMapToolsTutorial: (has_displayed_trip: boolean) => Promise<void>;
  nextStep: () => void;
  prevStep: () => void;
  skipTutorial: () => void;
}

const tutorial_context = createContext<TutorialContextValue | null>(null);

export function TutorialProvider({
  enabled,
  children,
}: PropsWithChildren<{ enabled: boolean }>) {
  const { profile } = useProfile();
  const [is_active, setIsActive] = useState(false);
  const [is_saving, setIsSaving] = useState(false);
  const [active_tour, setActiveTour] = useState<TourKind>('onboarding');
  const [active_trip_id, setActiveTripId] = useState<string | null>(null);
  const [tools_has_summary, setToolsHasSummary] = useState(true);
  const [map_tools_open_signal, setMapToolsOpenSignal] = useState(0);
  const [step_index, setStepIndex] = useState(0);
  const [checked_user_id, setCheckedUserId] = useState<string | null>(null);
  const is_active_ref = useRef(false);
  const launch_timer_ref = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    is_active_ref.current = is_active;
  }, [is_active]);

  useEffect(() => {
    return () => {
      if (launch_timer_ref.current) {
        clearTimeout(launch_timer_ref.current);
      }
    };
  }, []);

  const getSteps = useCallback(
    (tour: TourKind, trip_id: string | null, has_summary: boolean): TourStep[] => {
      if (tour === 'first_trip') {
        return trip_id
          ? first_trip_tour_steps
          : first_trip_tour_steps.filter((step) => step.route !== '/(main)/trip/[id]');
      }
      if (tour === 'map_tools') {
        return has_summary
          ? map_tools_tour_steps
          : map_tools_tour_steps.filter((step) => step.target !== 'tools_summary_button');
      }
      return tour_steps;
    },
    [],
  );

  const active_steps = useMemo(
    () => getSteps(active_tour, active_trip_id, tools_has_summary),
    [active_tour, active_trip_id, getSteps, tools_has_summary],
  );

  const navigateForStep = useCallback(
    (tour: TourKind, index: number, trip_id: string | null, has_summary = tools_has_summary) => {
      const steps = getSteps(tour, trip_id, has_summary);
      const step = steps[index];
      if (!step) return;
      if (step.route === '/(main)/trip/[id]') {
        if (trip_id) {
          router.navigate({ pathname: '/(main)/trip/[id]', params: { id: trip_id } });
        } else {
          router.navigate('/(main)/(tabs)/trips');
        }
        return;
      }
      router.navigate(step.route);
    },
    [getSteps, tools_has_summary],
  );

  useEffect(() => {
    if (!enabled || !profile?.id || checked_user_id === profile.id) return;
    let active = true;
    const user_id = profile.id;
    void hasCompletedTutorial(user_id).then((completed) => {
      if (!active) return;
      setCheckedUserId(user_id);
      if (!completed) {
        setActiveTour('onboarding');
        setActiveTripId(null);
        setStepIndex(0);
        setIsActive(true);
        router.navigate('/(main)/(tabs)');
      }
    });
    return () => {
      active = false;
    };
  }, [checked_user_id, enabled, profile?.id]);

  const finishAndPersist = useCallback(async () => {
    if (is_saving) return;
    const completed_tour = active_tour;
    const return_trip_id = active_trip_id;
    setIsSaving(true);
    try {
      if (profile?.id) {
        if (completed_tour === 'first_trip') {
          await markFirstTripTutorialCompleted(profile.id);
        } else if (completed_tour === 'map_tools') {
          await markMapToolsTutorialCompleted(profile.id);
        } else {
          await markTutorialCompleted(profile.id);
        }
      }
    } finally {
      setIsSaving(false);
      setIsActive(false);
      setStepIndex(0);
      if (completed_tour === 'first_trip' && return_trip_id) {
        router.navigate({ pathname: '/(main)/trip/[id]', params: { id: return_trip_id } });
      } else {
        router.navigate('/(main)/(tabs)');
      }
    }
  }, [active_tour, active_trip_id, is_saving, profile?.id]);

  const startTutorial = useCallback(() => {
    if (launch_timer_ref.current) {
      clearTimeout(launch_timer_ref.current);
      launch_timer_ref.current = null;
    }
    setActiveTour('onboarding');
    setActiveTripId(null);
    setStepIndex(0);
    setIsActive(true);
    navigateForStep('onboarding', 0, null);
  }, [navigateForStep]);

  const beginFirstTripTour = useCallback(
    (trip_id: string | null) => {
      setActiveTour('first_trip');
      setActiveTripId(trip_id);
      setStepIndex(0);
      setIsActive(true);
      navigateForStep('first_trip', 0, trip_id);
    },
    [navigateForStep],
  );

  const startFirstTripTutorial = useCallback(
    async (trip_id?: string | null) => {
      if (launch_timer_ref.current) {
        clearTimeout(launch_timer_ref.current);
        launch_timer_ref.current = null;
      }
      let target_id = trip_id ?? null;
      if (!target_id) {
        try {
          const trips = await listPowerSyncTrips();
          target_id = trips[0]?.id ?? null;
        } catch {
          target_id = null;
        }
      }
      beginFirstTripTour(target_id);
    },
    [beginFirstTripTour],
  );

  const maybeStartFirstTripTutorial = useCallback(
    async (trip_id: string) => {
      if (!profile?.id || is_active_ref.current || is_saving) return;
      const completed = await hasCompletedFirstTripTutorial(profile.id);
      if (completed || is_active_ref.current) return;
      if (launch_timer_ref.current) {
        clearTimeout(launch_timer_ref.current);
      }
      // Give TripDetailScreen a brief tick to mount before spotlighting its controls.
      launch_timer_ref.current = setTimeout(() => {
        launch_timer_ref.current = null;
        if (!is_active_ref.current) {
          beginFirstTripTour(trip_id);
        }
      }, 260);
    },
    [beginFirstTripTour, is_saving, profile],
  );

  const beginMapToolsTour = useCallback(
    (has_displayed_trip: boolean) => {
      setActiveTour('map_tools');
      setToolsHasSummary(has_displayed_trip);
      setStepIndex(0);
      setIsActive(true);
      setMapToolsOpenSignal((count) => count + 1);
      navigateForStep('map_tools', 0, null, has_displayed_trip);
    },
    [navigateForStep],
  );

  const startMapToolsTutorial = useCallback(
    async (has_displayed_trip?: boolean) => {
      if (launch_timer_ref.current) {
        clearTimeout(launch_timer_ref.current);
        launch_timer_ref.current = null;
      }
      let has_summary = has_displayed_trip;
      if (has_summary === undefined) {
        try {
          const trips = await listPowerSyncTrips();
          has_summary = trips.length > 0;
        } catch {
          has_summary = false;
        }
      }
      beginMapToolsTour(has_summary);
    },
    [beginMapToolsTour],
  );

  const maybeStartMapToolsTutorial = useCallback(
    async (has_displayed_trip: boolean) => {
      if (!profile?.id || is_active_ref.current || is_saving) return;
      const completed = await hasCompletedMapToolsTutorial(profile.id);
      if (completed || is_active_ref.current) return;
      if (launch_timer_ref.current) {
        clearTimeout(launch_timer_ref.current);
      }
      // Give the tools menu a brief tick to open before spotlighting each button.
      launch_timer_ref.current = setTimeout(() => {
        launch_timer_ref.current = null;
        if (!is_active_ref.current) {
          beginMapToolsTour(has_displayed_trip);
        }
      }, 180);
    },
    [beginMapToolsTour, is_saving, profile],
  );

  const nextStep = useCallback(() => {
    if (is_saving) return;
    if (step_index >= active_steps.length - 1) {
      void finishAndPersist();
      return;
    }
    const next_index = step_index + 1;
    setStepIndex(next_index);
    navigateForStep(active_tour, next_index, active_trip_id);
  }, [active_steps.length, active_tour, active_trip_id, finishAndPersist, is_saving, navigateForStep, step_index]);

  const prevStep = useCallback(() => {
    if (is_saving || step_index <= 0) return;
    const prev_index = step_index - 1;
    setStepIndex(prev_index);
    navigateForStep(active_tour, prev_index, active_trip_id);
  }, [active_tour, active_trip_id, is_saving, navigateForStep, step_index]);

  const skipTutorial = useCallback(() => {
    void finishAndPersist();
  }, [finishAndPersist]);

  const value = useMemo<TutorialContextValue>(
    () => ({
      is_active,
      is_saving,
      active_tour,
      step_index,
      current_step: is_active ? (active_steps[step_index] ?? null) : null,
      total_steps: active_steps.length,
      map_tools_open_signal,
      startTutorial,
      startFirstTripTutorial,
      maybeStartFirstTripTutorial,
      startMapToolsTutorial,
      maybeStartMapToolsTutorial,
      nextStep,
      prevStep,
      skipTutorial,
    }),
    [
      active_steps,
      active_tour,
      is_active,
      is_saving,
      map_tools_open_signal,
      maybeStartFirstTripTutorial,
      maybeStartMapToolsTutorial,
      nextStep,
      prevStep,
      skipTutorial,
      startFirstTripTutorial,
      startMapToolsTutorial,
      startTutorial,
      step_index,
    ],
  );

  return <tutorial_context.Provider value={value}>{children}</tutorial_context.Provider>;
}

export function useTutorial(): TutorialContextValue {
  const value = useContext(tutorial_context);
  if (!value) {
    throw new Error('useTutorial must be used inside TutorialProvider.');
  }
  return value;
}
