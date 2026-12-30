import { DraftService } from './service';

const service = new DraftService();

export const saveDraft = async (area: string, text: string) => {
  return service.write(area, text);
};
