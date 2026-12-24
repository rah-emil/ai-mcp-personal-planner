export interface Link {
  url: string;
  /** To show where the link leads, because it comes from an agent. */
  host: string;
}

/** The first web address in a text. */
export function firstLink(text: string): Link | null {
  const match = /https?:\/\/([^\s/?#\\<>"'`)\]]+)[^\s\\<>"'`)\]]*/i.exec(text);
  if (!match?.[1]) return null;
  const end = /[.,;:!?]+$/;
  return {
    url: match[0].replace(end, ''),
    host: match[1].replace(end, '').replace(/^.*@/, '').replace(/^www\./i, ''),
  };
}
