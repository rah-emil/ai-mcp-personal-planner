import { setAudioModeAsync, createAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

// Loaded ahead, so that the sound comes together with the tap.
const chime = createAudioPlayer(require('../../assets/done.wav'));
// Music goes on playing, and the mute switch silences the sound.
void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });

/** What the owner feels and hears when a task is done. */
export function celebrate(): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  // It stays at its end after it has played.
  void chime.seekTo(0, 0, 0).then(() => chime.play());
}

/** One more time counted, with more to go. */
export function acknowledge(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}
