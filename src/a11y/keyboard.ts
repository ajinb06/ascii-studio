/**
 * Shared keyboard rules for controls that act like a button but are not one.
 *
 * Native buttons already handle Enter and Space. Custom elements with
 * `role="button"` must call this helper so they match the native behaviour.
 */
export function isActivationKey(key: string): boolean {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

/**
 * Runs the action when the key is Enter or Space, and stops the browser from
 * scrolling or submitting. Returns true when the action ran.
 */
export function handleActivationKey(
  event: Pick<KeyboardEvent, 'key' | 'preventDefault'>,
  action: () => void,
): boolean {
  if (!isActivationKey(event.key)) return false;
  event.preventDefault();
  action();
  return true;
}
