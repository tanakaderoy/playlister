import { Stack } from 'expo-router';
import { TransferDraftProvider } from '../../transfer/draft';

export default function TransferLayout() {
  return (
    <TransferDraftProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </TransferDraftProvider>
  );
}
