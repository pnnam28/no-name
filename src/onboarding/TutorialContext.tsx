import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { router } from 'expo-router';
import { useProfile } from '@/profile/ProfileProvider';
import { hasCompletedTutorial, markTutorialCompleted } from '@/powersync/user-references';

export interface TourStep {
  id: string;
  route: '/(main)/(tabs)' | '/(main)/(tabs)/camera' | '/(main)/(tabs)/trips';
  kicker: string;
  title: string;
  body: string;
  clay: 'map' | 'camera' | 'journal';
  target:
    | 'tab_map'
    | 'tab_camera'
    | 'tab_trips'
    | 'trips_new_button'
    | 'camera_shutter'
    | 'map_trip_bar'
    | 'trips_first_card';
  card_position: 'top' | 'middle' | 'bottom_above_bar';
  action_label?: string;
}

export const tour_steps: TourStep[] = [
  {
    id: 'tab_map',
    route: '/(main)/(tabs)',
    kicker: 'Bottom tab 1 of 3',
    title: 'Map tab',
    body: 'This is your home base. See your live location, route lines, and pinned memories.',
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

interface TutorialContextValue {
  is_active: boolean;
  is_saving: boolean;
  step_index: number;
  current_step: TourStep | null;
  total_steps: number;
  startTutorial: () => void;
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
  const [step_index, setStepIndex] = useState(0);
  const [checked_user_id, setCheckedUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !profile?.id || checked_user_id === profile.id) return;
    let active = true;
    const user_id = profile.id;
    void hasCompletedTutorial(user_id).then((completed) => {
      if (!active) return;
      setCheckedUserId(user_id);
      if (!completed) {
        setStepIndex(0);
        setIsActive(true);
        router.navigate('/(main)/(tabs)');
      }
    });
    return () => {
      active = false;
    };
  }, [checked_user_id, enabled, profile?.id]);

  const navigateForStep = useCallback((index: number) => {
    const step = tour_steps[index];
    if (!step) return;
    router.navigate(step.route);
  }, []);

  const finishAndPersist = useCallback(async () => {
    if (is_saving) return;
    setIsSaving(true);
    try {
      if (profile?.id) {
        await markTutorialCompleted(profile.id);
      }
    } finally {
      setIsSaving(false);
      setIsActive(false);
      setStepIndex(0);
      router.navigate('/(main)/(tabs)');
    }
  }, [is_saving, profile?.id]);

  const startTutorial = useCallback(() => {
    setStepIndex(0);
    setIsActive(true);
    navigateForStep(0);
  }, [navigateForStep]);

  const nextStep = useCallback(() => {
    if (is_saving) return;
    if (step_index >= tour_steps.length - 1) {
      void finishAndPersist();
      return;
    }
    const next_index = step_index + 1;
    setStepIndex(next_index);
    navigateForStep(next_index);
  }, [finishAndPersist, is_saving, navigateForStep, step_index]);

  const prevStep = useCallback(() => {
    if (is_saving || step_index <= 0) return;
    const prev_index = step_index - 1;
    setStepIndex(prev_index);
    navigateForStep(prev_index);
  }, [is_saving, navigateForStep, step_index]);

  const skipTutorial = useCallback(() => {
    void finishAndPersist();
  }, [finishAndPersist]);

  const value = useMemo<TutorialContextValue>(
    () => ({
      is_active,
      is_saving,
      step_index,
      current_step: is_active ? (tour_steps[step_index] ?? null) : null,
      total_steps: tour_steps.length,
      startTutorial,
      nextStep,
      prevStep,
      skipTutorial,
    }),
    [is_active, is_saving, nextStep, prevStep, skipTutorial, startTutorial, step_index],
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
