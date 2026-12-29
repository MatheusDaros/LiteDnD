export function shouldReleaseSuggestionHold(
  turnFinished: boolean,
  isScrollable: boolean,
  userReturnedToBottom: boolean,
): boolean {
  return turnFinished && (!isScrollable || userReturnedToBottom);
}
