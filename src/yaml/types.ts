/** A converted text, with notes on what it could not carry over or may surprise. */
export type Conversion = { text: string; notes: string[] };

export type ConversionResult = { ok: true; value: Conversion } | { ok: false; error: string };

export type ConversionOptions = {
  /** Fails rather than give a longer text. A few aliases can stand for a huge one. */
  maxLength?: number;
};

export const TOO_LONG = "The result is too large to show here.";
export const TOO_DEEP = "This is nested too deeply to convert.";
