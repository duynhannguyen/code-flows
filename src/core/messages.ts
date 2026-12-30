export type Message =
  | { type: 'ready' | 'back' | 'close' | 'copy' }
  | { type: 'open' | 'pin' | 'delete'; id: string }
  | { type: 'select' | 'recheck'; step: string }
  | { type: 'accept'; step: string; index: number };

/** A message from the webview, or undefined when it is not one of ours. */
export function parseMessage(value: unknown): Message | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { type, id, step, index } = value as Record<string, unknown>;
  switch (type) {
    case 'ready':
    case 'back':
    case 'close':
    case 'copy':
      return { type };
    case 'open':
    case 'pin':
    case 'delete':
      return typeof id === 'string' ? { type, id } : undefined;
    case 'select':
    case 'recheck':
      return typeof step === 'string' ? { type, step } : undefined;
    case 'accept':
      return typeof step === 'string' && Number.isInteger(index) ? { type, step, index: index as number } : undefined;
    default:
      return undefined;
  }
}
