import type { ErrorDetails } from '@playlister/core';
import { Button, Sheet, space, Text } from '@playlister/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { copyText } from '../../lib/exportFile';
import { serviceName } from '../job/phaseLabels';
import { useErrorDetails } from './showError';

function lines({ code, provider, status, message }: ErrorDetails): string {
  return [
    `Code: ${code}`,
    provider ? `Service: ${serviceName(provider)}` : null,
    status === undefined ? null : `Status: ${status}`,
    `Message: ${message}`,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

/** Mounted once, at the root. `openErrorDetails` shows it. */
export function ErrorDetailsSheet() {
  const { details, open } = useErrorDetails();
  if (!details) return null;
  return (
    <Details
      // A new error starts with nothing copied.
      key={lines(details)}
      text={lines(details)}
      open={open}
      onClose={() => useErrorDetails.setState({ open: false })}
    />
  );
}

function Details({ text, open, onClose }: { text: string; open: boolean; onClose: () => void }) {
  // Said on the button: a toast would be behind the sheet.
  const [copied, setCopied] = useState<'yes' | 'no'>();

  async function copy() {
    const done = await copyText(text).catch(() => false);
    setCopied(done ? 'yes' : 'no');
  }

  return (
    <Sheet
      visible={open}
      onClose={() => {
        setCopied(undefined);
        onClose();
      }}
      title="Error details"
      testID="error-details"
      footer={
        <Button
          label={copied === 'yes' ? 'Copied' : copied === 'no' ? "Couldn't copy" : 'Copy details'}
          iconLeft={copied === 'yes' ? 'check' : 'copy'}
          fullWidth
          onPress={copy}
        />
      }
    >
      <View style={styles.text}>
        <Text variant="callout" selectable>
          {text}
        </Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  text: { gap: space.sm },
});
