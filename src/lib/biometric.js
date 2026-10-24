// Bridge to the native BiometricVault plugin (android/.../BiometricVault.java). Android app only.
import { Capacitor, registerPlugin } from '@capacitor/core';

const Native = registerPlugin('BiometricVault');
export const bioSupported = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/** { available, reason: 'ok'|'none_enrolled'|'no_hardware'|'security_update'|'unavailable'|'web', enrolled } */
export async function bioStatus() {
  if (!bioSupported()) return { available: false, reason: 'web', enrolled: false };
  try { return await Native.status(); } catch { return { available: false, reason: 'unavailable', enrolled: false }; }
}

/** Shows the system prompt; resolves { ct, iv } to store. Rejects with err.code CANCELLED|LOCKOUT|ERROR. */
export const bioEnable = (secret) => Native.enable({ secret });
/** Shows the system prompt; resolves { secret }. Rejects with err.code CANCELLED|LOCKOUT|INVALIDATED|NOT_ENROLLED|ERROR. */
export const bioUnlock = ({ ct, iv }) => Native.unlock({ ct, iv });
export const bioDisable = () => (bioSupported() ? Native.disable() : Promise.resolve());

export const BIO_REASON = {
  none_enrolled: 'Add a fingerprint in your phone’s Settings first.',
  no_hardware: 'This phone has no fingerprint sensor.',
  security_update: 'Your phone needs a security update to use fingerprints.',
  unavailable: 'Fingerprint sensor is unavailable right now.',
  web: 'Available in the Android app.',
};
