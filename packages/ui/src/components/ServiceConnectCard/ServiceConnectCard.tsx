import { StyleSheet, View } from 'react-native';
import { type ConnectionState, connectedAs } from '../../rows';
import { SERVICE_META, type ServiceId } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { radii, space } from '../../tokens';
import { Button } from '../Button';
import { Card } from '../Card';
import { type FeatherName, Icon } from '../Icon';
import { ServiceBadge } from '../ServiceBadge';
import { Text } from '../Text';

export type { ConnectionState };

export interface ServiceConnectCardProps {
  service: ServiceId;
  state: ConnectionState;
  description: string; // e.g. "Read and write playlists"
  onConnect: () => void; // YouTube Music: opens method chooser sheet
  onDisconnect: () => void;
  onFix?: () => void; // expired/error: "Reconnect"
  readOnlyNote?: string; // Apple Music: "Read-only · paste a public link"
  comingSoon?: boolean; // no actions; wins over `state` (roadmap D21)
  testID?: string;
}

interface Chip {
  label: string;
  icon?: FeatherName;
  fill: 'successSoft' | 'warningSoft' | 'dangerSoft' | 'surfaceSunken';
  color: 'success' | 'warning' | 'danger' | 'textMuted';
}

const NOT_CONNECTED: Chip = { label: 'Not connected', fill: 'surfaceSunken', color: 'textMuted' };

const STATE_CHIPS: Record<ConnectionState['status'], Chip> = {
  disconnected: NOT_CONNECTED,
  connecting: NOT_CONNECTED,
  connected: { label: 'Connected', icon: 'check', fill: 'successSoft', color: 'success' },
  expired: { label: 'Expired', icon: 'alert-circle', fill: 'warningSoft', color: 'warning' },
  error: { label: 'Error', icon: 'alert-triangle', fill: 'dangerSoft', color: 'danger' },
};

const COMING_SOON: Chip = {
  label: 'Coming soon',
  icon: 'clock',
  fill: 'surfaceSunken',
  color: 'textMuted',
};

const NO_SIGN_IN: Chip = { label: 'No sign-in needed', fill: 'surfaceSunken', color: 'textMuted' };

export function ServiceConnectCard({
  service,
  state,
  description,
  onConnect,
  onDisconnect,
  onFix,
  readOnlyNote,
  comingSoon = false,
  testID,
}: ServiceConnectCardProps) {
  const { colors } = useTheme();
  const { name, readOnly } = SERVICE_META[service];
  const hasActions = !comingSoon && !readOnly;
  const chip = comingSoon ? COMING_SOON : readOnly ? NO_SIGN_IN : STATE_CHIPS[state.status];

  let detail = description;
  let detailColor: 'textMuted' | 'danger' = 'textMuted';
  if (hasActions && state.status === 'connected') {
    detail = connectedAs(state.accountLabel, state.method);
  } else if (hasActions && state.status === 'error') {
    detail = state.message;
    detailColor = 'danger';
  }

  return (
    // Not `accessible`: that would merge the buttons into the group on native.
    <View role="group" aria-label={`${name}, ${chip.label}`} testID={testID}>
      <Card padding="lg">
        <View style={styles.header}>
          {/* The badge and chip align themselves to the start of their parent. */}
          <View>
            <ServiceBadge service={service} size="md" />
          </View>
          <View style={[styles.chip, { backgroundColor: colors[chip.fill] }]}>
            {chip.icon ? <Icon name={chip.icon} size={16} color={chip.color} /> : null}
            <Text variant="caption" color={chip.color} numberOfLines={1}>
              {chip.label}
            </Text>
          </View>
        </View>

        <View style={styles.detail}>
          <Text variant="footnote" color={detailColor}>
            {detail}
          </Text>
        </View>

        {!comingSoon && readOnly && readOnlyNote ? (
          <View style={styles.note}>
            <Icon name="info" size={16} color="textMuted" />
            <View style={styles.noteText}>
              <Text variant="footnote" color="textMuted">
                {readOnlyNote}
              </Text>
            </View>
          </View>
        ) : null}

        {hasActions ? (
          // A row keeps the button at its own width, aligned to the start.
          <View style={styles.actions}>
            {state.status === 'disconnected' || state.status === 'connecting' ? (
              <Button
                label="Connect"
                size="sm"
                onPress={onConnect}
                loading={state.status === 'connecting'}
              />
            ) : state.status === 'connected' ? (
              <Button label="Disconnect" size="sm" variant="ghost" onPress={onDisconnect} />
            ) : (
              <Button
                label="Reconnect"
                size="sm"
                variant="secondary"
                onPress={onFix ?? onConnect}
              />
            )}
          </View>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: space.xl,
    paddingHorizontal: space.sm,
    gap: space.xs,
    borderRadius: radii.pill,
  },
  detail: { marginTop: space.sm },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.md },
  noteText: { flex: 1 },
  actions: { flexDirection: 'row', marginTop: space.md },
});
