import { Stack } from 'expo-router';
import { ProfileHome } from '@/profile/ProfileHome';
import { LocalDataProvider } from '@/local/LocalDataProvider';
import { CurrentTripProvider } from '@/trips/CurrentTripProvider';
import { LocationTrackingProvider } from '@/map/LocationTrackingProvider';
import { useThemeTokens } from '@/hooks/use-theme';

export default function MainLayout() {
  const tokens = useThemeTokens();
  return (
    <ProfileHome>
      <LocalDataProvider>
        <CurrentTripProvider>
          <LocationTrackingProvider>
            <Stack
              screenOptions={{
                headerShown: false,
                animation: 'slide_from_right',
                contentStyle: { backgroundColor: tokens.colors.background },
              }}
            />
          </LocationTrackingProvider>
        </CurrentTripProvider>
      </LocalDataProvider>
    </ProfileHome>
  );
}
