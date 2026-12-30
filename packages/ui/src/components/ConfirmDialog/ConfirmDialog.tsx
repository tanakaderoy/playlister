import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { space } from '../../tokens';
import { Button } from '../Button';
import { Overlay } from '../internal/overlay';
import { Text } from '../Text';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string; // default "Cancel"
  destructive?: boolean; // confirm uses 'danger' variant
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

const MAX_WIDTH = 400;

export function ConfirmDialog({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
  testID,
}: ConfirmDialogProps) {
  const { width } = useWindowDimensions();

  return (
    <Overlay
      visible={visible}
      onClose={onCancel}
      placement="center"
      title={title}
      testID={testID}
      headerStyle={styles.header}
      panelStyle={{ width: Math.min(MAX_WIDTH, width - space.xxl) }}
    >
      <View style={styles.body}>
        <Text variant="callout">{body}</Text>
      </View>
      <View style={styles.footer}>
        <Button label={cancelLabel} variant="secondary" onPress={onCancel} />
        <Button
          label={confirmLabel}
          variant={destructive ? 'danger' : 'primary'}
          onPress={onConfirm}
        />
      </View>
    </Overlay>
  );
}

const styles = StyleSheet.create({
  header: { paddingTop: space.lg, paddingHorizontal: space.lg },
  body: { paddingTop: space.sm, paddingHorizontal: space.lg },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: space.sm,
    padding: space.lg,
  },
});
