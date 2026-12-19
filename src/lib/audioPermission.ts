export async function waitForPlaybackPermission(
  context: Pick<AudioContext, "state" | "resume">,
  timeoutMs = 400,
  resumeAttempt?: Promise<void>,
): Promise<boolean> {
  if (context.state === "running") return true;
  try {
    const attempt = resumeAttempt ?? context.resume();
    const resumed = await Promise.race([
      attempt.then(() => true, () => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
    ]);
    return resumed && (context.state as AudioContextState) === "running";
  } catch {
    return false;
  }
}
