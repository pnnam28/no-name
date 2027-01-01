import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useLocalData } from '@/local/LocalDataProvider';
import type { TripRepository } from '@/local/repository';
import { useLocalQuery } from '@/features/use-local-query';
import { saveErrorMessage } from '@/local/media';
import { Button, Empty, Feedback, Page, useUiStyles } from '@/features/ui';

const notices = (repo: TripRepository) => repo.listNotices();

export default function UpdatesScreen() {
  const repo = useLocalData();
  const { tokens, styles: ui } = useUiStyles();
  const { value: items, error } = useLocalQuery(notices, []);
  const [unread, setUnread] = useState(false);
  const [message, setMessage] = useState('');
  const shown = unread ? items.filter((item) => !item.read_at) : items;
  return (
    <Page title="Updates" back>
      <View style={ui.row}>
        <View style={{ flex: 1 }}>
          <Button title="All" secondary={unread} onPress={() => setUnread(false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Unread" secondary={!unread} onPress={() => setUnread(true)} />
        </View>
      </View>
      <Button
        title="Mark all read"
        secondary
        disabled={!items.some((item) => !item.read_at)}
        onPress={() => {
          void repo.markRead().catch((failure) => setMessage(saveErrorMessage(failure)));
        }}
      />
      <Feedback text={message || error} />
      {shown.length === 0 && (
        <Empty
          symbol="✓"
          clay="journal"
          title="All cozy & caught up"
          body="Updates about your saved trips will show up here. Shared trip alerts arrive when sharing connects."
        />
      )}
      {shown.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          accessibilityLabel={`${item.read_at ? '' : 'Unread. '}${item.title}`}
          onPress={() => {
            void repo
              .markRead(item.id)
              .then(() => {
                if (item.trip_id) router.push({ pathname: '/(main)/trip/[id]', params: { id: item.trip_id } });
              })
              .catch((failure) => setMessage(saveErrorMessage(failure)));
          }}
          style={[
            ui.card,
            {
              borderLeftWidth: item.read_at ? 1 : 4,
              borderLeftColor: item.read_at ? tokens.colors.border : tokens.colors.accent,
            },
          ]}>
          <Text style={ui.label}>{item.title}</Text>
          <Text style={ui.copy}>{item.body}</Text>
          <Text style={ui.small}>
            {new Date(item.created_at).toLocaleString()} ·{' '}
            {item.id.startsWith('announcement:')
              ? 'Update'
              : item.id.startsWith('ws:') || item.id.startsWith('push:')
                ? 'Live'
                : 'This phone'}
          </Text>
        </Pressable>
      ))}
    </Page>
  );
}
