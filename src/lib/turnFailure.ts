/** Says in plain words why Google refused or never answered. Unrecognized failures get the caller's generic sentence rather than a guessed cause. */
export function describeTurnFailure(error: unknown, unrecognized = "The story could not continue. Try again in a moment."): string {
  const { status, message } = (typeof error === "object" && error !== null ? error : {}) as { status?: unknown; message?: unknown };
  const text = typeof message === "string" ? message : "";
  if (/spend(ing)? (cap|limit)/i.test(text)) return "Google stopped the request because your account reached its spending cap. Raise the cap in Google AI Studio or wait for it to reset.";
  if (status === 429 && /resource (has been )?exhausted/i.test(text) && !/quota/i.test(text)) return "Google is busy right now. Wait a minute, then try again.";
  if (status === 429) return /per ?day|daily/i.test(text)
    ? "Your Google account used up today's allowance for this model. Try again tomorrow or pick another model in Settings."
    : "Google is limiting requests on your account right now. Wait a minute, then try again. If it keeps happening, check your quota in Google AI Studio.";
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key (not valid|expired)/i.test(text)) return "Google did not accept your API key. Check it in Settings.";
  if (status === 404) return "Google could not find the chosen model. Pick another one in Settings.";
  if (typeof status === "number" && status >= 500) return "Google's AI is having trouble right now. Try again in a moment.";
  if (/failed to fetch|networkerror|load failed/i.test(text)) return "Google could not be reached. Check your internet connection, then try again.";
  return unrecognized;
}
