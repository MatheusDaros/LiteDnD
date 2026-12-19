export async function waitForPlaybackPermission(
  context: Pick<AudioContext, "state" | "resume">,
  timeoutMs = 400,
): Promise<boolean> {
  if (context.state === "running") return true;
  try {
    const resumed = await Promise.race([
      context.resume().then(() => true, () => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
    ]);
    return resumed && (context.state as AudioContextState) === "running";
  } catch {
    return false;
  }
}
