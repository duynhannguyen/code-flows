import { saveDraft } from './api';
import { track } from './track';

export function Story({ area }: { area: string }) {
  const text = 'story';

  const save = async () => {
    const sent = await saveDraft(
      area,
      text,
    );
    track('save');
    return sent;
  };

  return <button onClick={save}>Save</button>;
}
