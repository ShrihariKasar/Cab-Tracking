import { NativeModules, Platform } from 'react-native';

const nativeVoice = NativeModules.VoiceNav;

class VoiceNavService {
  private muted = false;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    if (next) {
      this.stop();
    }
  }

  speak(text: string, flush = true): void {
    if (this.muted) return;
    const clean = (text || '').trim();
    if (!clean) return;
    if (Platform.OS === 'android') {
      try {
        nativeVoice?.speak?.(clean, flush);
      } catch {
        // Safely ignore if running on an older APK without native VoiceNav module
      }
    }
  }

  stop(): void {
    if (Platform.OS === 'android') {
      try {
        nativeVoice?.stop?.();
      } catch {
        // Safely ignore
      }
    }
  }
}

export const voiceNav = new VoiceNavService();
