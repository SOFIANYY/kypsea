import { Directory, File, Paths } from "expo-file-system";

/** Removes chat attachments downloaded for preview. Sign-out still finishes if the cache cannot be read. */
export function clearChatCache() {
  try {
    const cache = new Directory(Paths.cache);
    if (!cache.exists) return;
    for (const entry of cache.list()) {
      if (entry instanceof File && entry.name.startsWith("chat-")) entry.delete();
    }
  } catch {
    // The session is cleared either way.
  }
}
