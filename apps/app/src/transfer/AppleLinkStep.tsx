import { Text } from '@playlister/ui';
import { WizardScreen } from './WizardScreen';

/** Step 2 for an Apple Music source. Placeholder until the paste-link flow lands (#39). */
export function AppleLinkStep() {
  return (
    <WizardScreen step={2} title="Paste an Apple Music link">
      <Text variant="footnote" color="textMuted">
        Apple Music links arrive in the next update.
      </Text>
    </WizardScreen>
  );
}
