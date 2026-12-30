export class DraftService {
  write(area: string, text: string) {
    return `${area}:${text}`;
  }
}
